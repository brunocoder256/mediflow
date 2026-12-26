"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Search, ShoppingCart, Plus, Minus, Trash2, Banknote, CreditCard, Smartphone, Pause, Receipt as ReceiptIcon, WifiOff, Wifi, MapPin, RefreshCw, AlertTriangle, Clock, User, X, Eye, RotateCcw, CheckCircle2 } from "lucide-react";
import { Receipt, printReceipt } from "@/components/receipt";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { useSessionContext } from "@/hooks/session-context";
import { db } from "@/lib/offline/db";
import { processSyncQueue, setupAutoSync, queuePosSale, listCurrentSyncQueue } from "@/lib/offline/sync";
import { cachedFetch, invalidateCache } from "@/lib/offline/cached-fetch";
import { applyOfflineSaleStockAdjustment, fefoDecrement, type OfflineSaleLine } from "@/lib/offline/offline-stock";
import { readUserContext, writeUserContext, getCachedCashierName } from "@/lib/offline/user-context";
import { rankProducts, matchesProduct, type PosSearchable } from "@/lib/pos-search";
import { usePendingCash } from "@/lib/offline/pending-overlay";
import { isSeparateCheckout, requiresHandover } from "@/lib/checkout-workflow";

type Product = {
  id: string;
  name: string;
  generic_name?: string | null;
  brand_name?: string | null;
  manufacturer?: string | null;
  dosage_form?: string | null;
  strength?: string | null;
  sku: string;
  barcode: string | null;
  category_name?: string | null;
  stock: number;
  price: number;
  category_id?: string | null;
  batches?: Array<{ id:string; batch_number:string; expiry_date:string; quantity_available:number; selling_price:number; purchase_price:number }>;
  is_active?: boolean;
  fefo_batch?: { batch_number:string; expiry_date:string } | null;
  expiry_status?: 'expired'|'near'|'ok'|'out';
  near_expiry_days?: number | null;
};

async function countOwnedQueueStatus(status: "pending" | "failed"): Promise<number> {
  const queue = await listCurrentSyncQueue();
  return queue.filter((entry) => entry.status === status).length;
}

type CartItem = {
  product_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  discount: number;
  discount_type?: 'fixed'|'percent';
  generic?: string | null;
  batches?: Product['batches'];
};

type CustomerOpt = { id:string; name:string; phone?:string|null; email?:string|null };

function formatUGX(n:number){ return `UGX ${n.toLocaleString('en-UG')}`; }
const SALE_CONFETTI = Array.from({length: 28}, (_,i)=>({
  left: `${(i*37)%100}%`,
  delay: `${(i%7)*0.09}s`,
  duration: `${1.8+(i%5)*0.18}s`,
  color: ["#14b8a6", "#22c55e", "#f59e0b", "#6366f1", "#ec4899", "#0ea5e9"][i%6],
  width: 6+(i%3)*2,
  height: 10+(i%4)*3,
}));
function daysUntil(dateStr:string){ const diff = new Date(dateStr).getTime() - Date.now(); return Math.ceil(diff/86400000); }
function expiryLabel(expiry:string, warningDays:number){
  const d=daysUntil(expiry);
  if(d<0) return { label:'NOT FOR SALE — expired', variant:'destructive' as const, text:'Expired' };
  if(d<=7) return { label:`⚠ Expires in ${d} days`, variant:'destructive' as const, text:`Expires in ${d}d` };
  if(d<=30) return { label:`⚠ Expires in ${d} days`, variant:'warning' as const, text:`Expires in ${d}d` };
  if(d<=warningDays) return { label:`⚠ Expires in ${d} days`, variant:'warning' as const, text:`Expires in ${d}d` };
  return null;
}
// Reserve the sold units in the in-memory POS grid after an offline sale — the same
// effect the online path gets from calling `fetchProducts` after checkout.
function applyOfflineProductDecrement(list: Product[], items: OfflineSaleLine[], expiryWarningDays: number): Product[] {
  const sold = new Map<string, number>();
  for (const it of items) {
    sold.set(it.product_id, (sold.get(it.product_id) ?? 0) + Number(it.quantity || 0));
  }
  const now = new Date();
  return list.map((p) => {
    const qty = sold.get(p.id);
    if (!qty || !p.batches?.length) return p;
    const { rows } = fefoDecrement(p.batches, qty);
    const batches = rows as NonNullable<Product["batches"]>;
    const stock = batches.reduce((s, b) => s + Number(b.quantity_available), 0);
    let expiry_status: Product["expiry_status"] = p.expiry_status;
    let near_days: number | null = p.near_expiry_days ?? null;
    let fefo: Product["fefo_batch"] = p.fefo_batch;
    const valid = batches.filter((b) => new Date(b.expiry_date) > now && Number(b.quantity_available) > 0);
    if (valid.length === 0) {
      expiry_status = stock === 0 ? "out" : "ok";
      near_days = null;
      fefo = null;
    } else {
      fefo = { batch_number: valid[0].batch_number, expiry_date: valid[0].expiry_date };
      const d = daysUntil(valid[0].expiry_date);
      if (d <= expiryWarningDays) {
        expiry_status = "near";
        near_days = d;
      } else {
        expiry_status = "ok";
        near_days = null;
      }
    }
    const price = batches.find((b) => Number(b.quantity_available) > 0 && new Date(b.expiry_date) > now)?.selling_price ?? p.price;
    return { ...p, batches, stock, price, fefo_batch: fefo, expiry_status, near_expiry_days: near_days };
  });
}

function NewCustomerInline({ onCreated, preserveCartNote }:{ onCreated:(c:any)=>void; preserveCartNote?:string }){
  const [name,setName]=React.useState(""); const [phone,setPhone]=React.useState(""); const [email,setEmail]=React.useState(""); const [dup,setDup]=React.useState<any[]>([]); const [busy,setBusy]=React.useState(false);
  const checkDup=React.useCallback(async()=>{
    if(!phone && !email && !name) { setDup([]); return; }
    const p=new URLSearchParams(); if(phone) p.set("phone",phone); if(email) p.set("email",email); if(name) p.set("name",name);
    try{ const r=await cachedFetch(`/api/customers?check=1&${p.toString()}`); if(Array.isArray(r)) setDup(r); }catch{}
  },[phone,email,name]);
  React.useEffect(()=>{ const t=setTimeout(checkDup,400); return()=>clearTimeout(t); },[checkDup]);
  const save=async(force=false)=>{
    if(!name.trim()) return alert("Name required");
    setBusy(true);
    try{
      if(!force && dup.length>0){ alert("A similar customer already exists — choose View Existing or Continue Anyway"); setBusy(false); return; }
      const payload:any={ display_name: name.trim(), name: name.trim(), phone: phone||null, email: email||null, customer_type:"INDIVIDUAL", continue_anyway: force };
      const r=await fetch("/api/customers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const j=await r.json();
      if(r.status===409 && j.duplicate_detected){ setDup(j.duplicates ?? []); setBusy(false); return; }
      if(!r.ok) throw new Error(j.error);
      setName(""); setPhone(""); setEmail(""); setDup([]); onCreated(j);
    }catch(e:any){ alert(e.message); }
    setBusy(false);
  };
  return (
    <div className="space-y-2">
      {dup.length>0 && <div className="border border-amber-300 bg-amber-50 rounded p-2 text-xs"><p className="font-medium flex items-center gap-1"><AlertTriangle className="h-3 w-3"/> A similar customer already exists.</p>{dup.map((d:any)=><div key={d.id} className="flex justify-between bg-white border rounded p-1 mt-1"><span>{d.display_name ?? d.name} • {d.phone}</span><button onClick={()=>onCreated(d)} className="text-primary underline">View Existing</button></div>)}</div>}
      <Input placeholder="Name *" value={name} onChange={e=>setName(e.target.value)} />
      <div className="flex gap-2"><Input placeholder="Phone" value={phone} onChange={e=>setPhone(e.target.value)} className="flex-1"/><Input placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} className="flex-1"/></div>
      <div className="flex gap-2">
        <Button size="sm" onClick={()=>save(false)} disabled={!name.trim()||busy} className="flex-1">{busy?"Saving...":"Save"}</Button>
        {dup.length>0 && <Button size="sm" variant="outline" onClick={()=>save(true)} disabled={busy} className="flex-1">Continue Anyway</Button>}
      </div>
      {preserveCartNote && <p className="text-xs text-muted-foreground">{preserveCartNote}</p>}
    </div>
  );
}

export default function PosPage(){
  const [products, setProducts] = React.useState<Product[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [cart, setCart] = React.useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod]=React.useState<'CASH'|'MOBILE_MONEY'|'CARD'|'BANK'|'OTHER'>('CASH');
  const [amountReceived, setAmountReceived]=React.useState<string>("");
  const [paymentRef, setPaymentRef]=React.useState("");
  const [branches,setBranches]=React.useState<any[]>([]);
  const [branchId,setBranchId]=React.useState("");
  const [receiptData, setReceiptData]=React.useState<any>(null);
  const [showSaleSuccess,setShowSaleSuccess]=React.useState(false);
  const [busy,setBusy]=React.useState(false);
  const [held,setHeld]=React.useState<any[]>([]);
  const [pendingCount,setPendingCount]=React.useState(0);
  const [syncing,setSyncing]=React.useState(false);
  const [syncError,setSyncError]=React.useState<string|null>(null);
  const [cashSession,setCashSession]=React.useState<any>(null);
  const [orgSettings,setOrgSettings]=React.useState<any>(null);
  const [organization,setOrganization]=React.useState<any>(null);
  const [customers,setCustomers]=React.useState<CustomerOpt[]>([]);
  const [selectedCustomer,setSelectedCustomer]=React.useState<CustomerOpt|null>(null);
  const [customerSearch,setCustomerSearch]=React.useState("");
  const [expiryWarningDays,setExpiryWarningDays]=React.useState(90);
  const [showPay,setShowPay]=React.useState(false);
  const [showMobilePay,setShowMobilePay]=React.useState(false);
  const [showBatch,setShowBatch]=React.useState<CartItem|null>(null);
  const [saleDiscount,setSaleDiscount]=React.useState<number>(0);
  const [splitMode,setSplitMode]=React.useState(false);
  const [splitPayments,setSplitPayments]=React.useState<Array<{id:string; method:'CASH'|'MOBILE_MONEY'|'CARD'|'BANK'|'OTHER'; amount:string; reference:string}>>([]);
  const [categoryFilter,setCategoryFilter]=React.useState<string>("all");
  const [categories,setCategories]=React.useState<any[]>([]);
  const [remoteResults,setRemoteResults]=React.useState<Product[]>([]);
  const [remoteSearching,setRemoteSearching]=React.useState(false);
  const {isOnline}=useOnlineStatus();
  const { me } = useSessionContext();
  const searchRef=React.useRef<HTMLInputElement>(null);
  const [cashierName,setCashierName]=React.useState<string>(()=> (typeof window!=="undefined" ? getCachedCashierName() : "Cashier") || "Cashier");
  const [showHeld,setShowHeld]=React.useState(false);
  const [showCustomer,setShowCustomer]=React.useState(false);
  const [showClear,setShowClear]=React.useState(false);
  const pendingCash = usePendingCash();
  const pendingSessionOpen = pendingCash.sessions.some((s:any)=> s.branch_id===branchId);
  const hasOpenSession = !!cashSession || pendingSessionOpen;
  // Workflow B: when the organization runs a separate salesperson/cashier checkout,
  // this POS prepares and submits a bill instead of collecting payment.
  const separateCheckout = isSeparateCheckout(orgSettings?.checkout_workflow, organization?.plan_tier);
  const handoverRequired = requiresHandover(orgSettings?.checkout_workflow, organization?.plan_tier);

  const fetchProducts = React.useCallback(async (bId:string)=>{
    if(!bId) return;
    setLoading(true);
    try{
      const [prodRes, invRes] = await Promise.all([
        cachedFetch<unknown>("/api/products") as Promise<any>,
        cachedFetch<{ stock: any[] }>("/api/inventory"),
      ]);
      const list:Array<any> = Array.isArray(prodRes) ? prodRes : prodRes.data ?? prodRes ?? [];
      // stock map per product for branch
      const stockRows: any[] = invRes.stock ?? [];
      const branchStock = stockRows.filter((b:any)=> b.branch_id===bId || !b.branch_id || b.branch_id==null);
      // group by product
      const map: Record<string,{ qty:number; price:number; batches:any[]}> = {};
      for(const b of branchStock){
        const pid=b.product_id;
        if(!map[pid]) map[pid]={qty:0, price:Number(b.selling_price??0), batches:[]};
        map[pid].qty += Number(b.quantity_available);
        map[pid].batches.push(b);
        if(!map[pid].price) map[pid].price = Number(b.selling_price ?? 0);
      }
      // also include orgSettings expiry days
      const mapped: Product[] = list.filter((p:any)=>p.is_active!==false).map((p:any)=>{
        const s=map[p.id];
        const batches: Product['batches'] = (s?.batches ?? []).sort((a:any,b:any)=> new Date(a.expiry_date).getTime()-new Date(b.expiry_date).getTime());
        const now=new Date();
        // expired vs near
        let expiry_status: Product['expiry_status']='ok';
        let near_days:number|null=null;
        let fefo:any=null;
        if(batches.length){
          const valid=batches.filter(b=> new Date(b.expiry_date)>now && Number(b.quantity_available)>0);
          if(valid.length===0){
            expiry_status = s && s.qty>0 ? 'expired' : 'out';
            if((s?.qty ?? 0)===0) expiry_status='out';
          } else {
            fefo={batch_number: valid[0].batch_number, expiry_date: valid[0].expiry_date};
            const d=daysUntil(valid[0].expiry_date);
            if(d<=expiryWarningDays) { expiry_status='near'; near_days=d; }
          }
        } else {
          if((s?.qty ?? 0)===0) expiry_status='out';
        }
        return {
          id:p.id,
          name:p.name,
          generic_name:p.generic_name ?? null,
          brand_name:p.brand_name ?? null,
          manufacturer:p.manufacturer ?? null,
          dosage_form:p.dosage_form ?? null,
          strength:p.strength ?? null,
          sku:p.sku ?? '',
          barcode:p.barcode ?? null,
          category_id:p.category_id ?? null,
          category_name:p.categories?.name ?? null,
          stock: s?.qty ?? 0,
          price: batches.find(b=>Number(b.quantity_available)>0 && new Date(b.expiry_date)>now)?.selling_price ?? s?.price ?? 0,
          batches,
          fefo_batch: fefo,
          expiry_status,
          near_expiry_days: near_days
        };
      });
      setProducts(mapped);
    }catch{ setProducts([]); }
    setLoading(false);
  },[expiryWarningDays]);

  // initial load: branches + org + categories
  React.useEffect(()=>{
    cachedFetch("/api/settings").then((j:any)=>{
      if(j.branches?.length){ setBranches(j.branches); if(!branchId) setBranchId(j.branches[0].id); }
      if(j.organization) setOrganization(j.organization);
      if(j.organization_settings){ setOrgSettings(j.organization_settings); setExpiryWarningDays(j.organization_settings.expiry_warning_days ?? 90); }
      if(typeof window!=="undefined"){
        writeUserContext({ branches: j.branches ?? undefined, organization: j.organization ?? undefined, organization_settings: j.organization_settings ?? undefined });
      }
    }).catch(()=>{
      const ctx = readUserContext();
      if(ctx?.branches?.length){ setBranches(ctx.branches); if(!branchId) setBranchId(ctx.branches[0].id); }
      if((ctx as any)?.organization) setOrganization((ctx as any).organization);
      if(ctx?.organization_settings){ setOrgSettings(ctx.organization_settings); setExpiryWarningDays((ctx.organization_settings as any).expiry_warning_days ?? 90); }
    });
    cachedFetch("/api/categories").then((j:any)=>{ if(Array.isArray(j)) setCategories(j); }).catch(()=>{});
  },[]);

  React.useEffect(()=>{
    if (me?.full_name) {
      setCashierName(me.full_name);
      writeUserContext({ full_name: me.full_name, email: me.email ?? null, organization_id: me.organization_id ?? null });
    }
  },[me]);

  // when branch changes refresh products + cash session + held sales
  React.useEffect(()=>{
    if(branchId){ fetchProducts(branchId); }
    if(branchId){
      cachedFetch(`/api/cash/sessions?current=true&branch_id=${branchId}`).then((j:any)=> setCashSession(j)).catch(()=>setCashSession(null));
      // held sales
      cachedFetch(`/api/sales?branch_id=${branchId}&status=HELD`).then((j:any)=>{
        const data = Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : [];
        setHeld(data);
      }).catch(()=>{});
    }
  },[branchId, fetchProducts]);

  // Persist the cart to IndexedDB (debounced) so a reload / accidental navigation
  // restores exactly what the cashier had. Keyed per branch.
  const cartPersistTimer = React.useRef<number | null>(null);
  React.useEffect(()=>{
    if(!branchId) return;
    if(cartPersistTimer.current) window.clearTimeout(cartPersistTimer.current);
    cartPersistTimer.current = window.setTimeout(async()=>{
      try{
        const orgId = organization?.id ?? "unknown";
        await db.cart.where("branch_id").equals(branchId).delete();
        if(cart.length){
          const rows = cart.map(c=>({
            id:`pos-${branchId}-${c.product_id}`,
            organization_id: orgId,
            branch_id: branchId,
            product_id: c.product_id,
            batch_id: (c.batches as any)?.[0]?.id ?? null,
            name: c.name,
            unit_price: Number(c.unit_price),
            quantity: Number(c.quantity),
            added_at: new Date().toISOString(),
            discount: Number(c.discount ?? 0),
            discount_type: c.discount_type ?? 'fixed',
            generic: c.generic ?? null,
            batches: c.batches ?? undefined,
          }));
          await db.cart.bulkPut(rows as any);
        }
      }catch{}
    }, 350);
    return ()=>{ if(cartPersistTimer.current) window.clearTimeout(cartPersistTimer.current); };
  },[cart, branchId, organization?.id]);

  // Restore a previously persisted cart once per branch, only if the cashier has
  // not already added lines this session (keeps live edits intact).
  const hydratedBranch = React.useRef<string | null>(null);
  React.useEffect(()=>{
    if(!branchId || hydratedBranch.current===branchId) return;
    hydratedBranch.current = branchId;
    (async()=>{
      try{
        const rows:any[] = await db.cart.where("branch_id").equals(branchId).toArray();
        if(!rows.length) return;
        const restored = rows.map((r:any)=>({
          product_id: r.product_id,
          name: r.name,
          quantity: Number(r.quantity)||1,
          unit_price: Number(r.unit_price)||0,
          discount: Number(r.discount ?? 0),
          discount_type: r.discount_type ?? 'fixed',
          generic: r.generic ?? null,
          batches: r.batches ?? undefined,
        }));
        setCart(prev => prev.length ? prev : restored);
        const c=await db.cart.where("branch_id").equals(branchId).delete();
        void c;
      }catch{}
    })();
  },[branchId]);

  // pending sync count polling + auto sync
  const [failedCount,setFailedCount]=React.useState(0);
  React.useEffect(()=>{
    const update=async()=>{
      const queue=await listCurrentSyncQueue();
      const c=queue.filter((entry)=>entry.status==="pending").length;
      setPendingCount(c);
      const f=queue.filter((entry)=>entry.status==="failed").length;
      setFailedCount(f);
      if(f>0){
        const failed=queue.filter((entry)=>entry.status==="failed");
        // show most recent failure
        failed.sort((a:any,b:any)=> new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
        setSyncError(failed[0]?.error ?? "Sync failed");
      } else setSyncError(null);
    };
    update();
    const id=setInterval(update, 2000);
    const cleanup=setupAutoSync(update);
    return ()=>{ clearInterval(id); cleanup(); };
  },[]);

  // keyboard shortcuts
  React.useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k'){ e.preventDefault(); searchRef.current?.focus(); }
      if(e.key==='Escape'){ setShowPay(false); setShowMobilePay(false); setShowHeld(false); setShowCustomer(false); setShowClear(false); setShowBatch(null); }
    };
    window.addEventListener('keydown', handler);
    return ()=> window.removeEventListener('keydown',handler);
  },[]);

  // customers fetch
  React.useEffect(()=>{
    const q=customerSearch.trim();
    cachedFetch(`/api/customers?search=${encodeURIComponent(q)}`).then((j:any)=> setCustomers(Array.isArray(j)?j:[])).catch(()=>{});
  },[customerSearch]);

  // Ranked relevance search over the in-memory grid. Exact barcode/SKU, name
  // prefixes and tokenized matches ("amox cap") all rank before simple substrings.
  const filtered = React.useMemo(()=>{
    const q=searchQuery.trim();
    if(!q) return categoryFilter==="all" ? products : products.filter(p=>p.category_id===categoryFilter);
    return rankProducts(
      products.filter(p=> categoryFilter==="all" || p.category_id===categoryFilter),
      q,
    );
  },[products, searchQuery, categoryFilter]);

  // Whole-catalog server fallback: when the loaded grid has no match, search the
  // full product table (covers products added/received after the grid loaded or
  // offline copies that went stale). Debounced; skipped while offline (grid-only).
  React.useEffect(()=>{
    const q=searchQuery.trim();
    if(!q){ setRemoteResults([]); return; }
    const localHit = products.some(p=> matchesProduct(p as PosSearchable, q));
    if(localHit || !isOnline){ setRemoteResults([]); return; }
    const t=setTimeout(async()=>{
      setRemoteSearching(true);
      try{
        const r:any = await cachedFetch(`/api/products?search=${encodeURIComponent(q)}&pos=1&branch_id=${encodeURIComponent(branchId || '')}`);
        const rows:any[] = Array.isArray(r) ? r : r.data ?? [];
        const fresh = rows
          .filter((xx:any)=> xx.is_active!==false && (categoryFilter==="all" || xx.category_id===categoryFilter))
          .filter((xx:any)=> !products.some(p=> p.id===xx.id)) // never duplicate grid items
          .map((xx:any)=>({
            ...xx,
            stock: Number(xx.stock ?? 0),
            price: Number(xx.price ?? xx.default_selling_price ?? 0),
            batches: Array.isArray(xx.batches) ? xx.batches : [],
          }));
        setRemoteResults(rankProducts(fresh as Product[], q, 12));
      }catch{
        setRemoteResults([]);
      }finally{
        setRemoteSearching(false);
      }
    }, 250);
    return ()=> clearTimeout(t);
  },[searchQuery, products, branchId, categoryFilter, isOnline]);

  const displayList = (filtered.length ? filtered : remoteResults) ?? [];
  const usingCatalogSearch = !!searchQuery.trim() && filtered.length===0 && (remoteResults.length>0 || remoteSearching);

  // barcode exact auto-add (no dialog)
  React.useEffect(()=>{
    const q=searchQuery.trim();
    if(!q || q.length<4) return;
    const exact=products.find(p=>p.barcode && p.barcode.toLowerCase()===q.toLowerCase());
    if(exact){ addToCart(exact); setSearchQuery(""); }
  },[searchQuery, products]);

  const addToCart=(p:Product)=>{
    if(p.expiry_status==='expired') { alert('NOT FOR SALE — all batches expired'); return; }
    if(p.stock===0) { alert('OUT OF STOCK'); return; }
    setCart(prev=>{
      const ex=prev.find(x=>x.product_id===p.id);
      if(ex){
        if(ex.quantity >= p.stock) { alert('Insufficient stock (available '+p.stock+')'); return prev; }
        return prev.map(x=> x.product_id===p.id ? {...x, quantity:x.quantity+1}:x);
      }
      return [...prev, { product_id:p.id, name:p.name, quantity:1, unit_price:p.price, discount:0, generic:p.generic_name, batches:p.batches }];
    });
  };
  const updateQty=(id:string, delta:number)=> setCart(c=> {
    const next=c.map(x=> x.product_id===id ? {...x, quantity: Math.max(0, x.quantity+delta)}:x).filter(x=>x.quantity>0);
    // validate against stock
    const p=products.find(pp=>pp.id===id);
    if(p && next.find(x=>x.product_id===id && x.quantity>p.stock)){
      alert('Insufficient stock');
      return c;
    }
    return next;
  });
  const setQtyFromInput=(id:string, val:string)=>{
    if(val.trim()==='') return;
    const n=Number(val);
    if(!Number.isFinite(n)) return;
    if(n<=0){ setCart(c=>c.filter(x=>x.product_id!==id)); return; }
    const p=products.find(pp=>pp.id===id);
    if(p && n>p.stock){ alert('Insufficient stock (available '+p.stock+')'); return; }
    setCart(c=>c.map(x=> x.product_id===id ? {...x, quantity:Math.floor(n)}:x));
  };
  const updateLineDiscount=(id:string, val:string, type:'fixed'|'percent'=(cart.find(c=>c.product_id===id)?.discount_type ?? 'fixed'))=>{
    const n=Number(val);
    if(!Number.isFinite(n) || n<0) return;
    setCart(c=> c.map(x=> x.product_id===id ? {...x, discount: n, discount_type:type}:x));
  };
  const removeItem=(id:string)=> setCart(c=>c.filter(x=>x.product_id!==id));
  const clearCart=()=>{ setCart([]); setSaleDiscount(0); setShowClear(false); setSplitPayments([]); setSplitMode(false); };

  const subtotal = React.useMemo(()=> cart.reduce((s,x)=>{
    const disc = x.discount_type==='percent' ? Math.round(x.quantity*x.unit_price*x.discount/100*100)/100 : x.discount;
    return s + x.quantity*x.unit_price - disc;
  },0),[cart]);
  const totalAfterSaleDisc = Math.max(0, Math.round((subtotal - saleDiscount)*100)/100);
  const change = (()=> {
    if(splitMode){
      const cashSum = splitPayments.filter(p=>p.method==='CASH').reduce((s,p)=> s+Number(p.amount||0),0);
      const totalPaid = splitPayments.reduce((s,p)=> s+Number(p.amount||0),0);
      if(cashSum>0 && totalPaid>=totalAfterSaleDisc) return Math.max(0, Math.round((cashSum - Math.max(0, totalAfterSaleDisc - (totalPaid - cashSum)))*100)/100);
      return 0;
    }
    return paymentMethod==='CASH' && amountReceived ? Math.max(0, Math.round((Number(amountReceived||0) - totalAfterSaleDisc)*100)/100) : 0;
  })();

  const canPay = (()=> {
    if(!cart.length) return false;
    if(busy) return false;
    if(!branchId) return false;
    if(splitMode){
      const sum = splitPayments.reduce((s,p)=> s+Number(p.amount||0),0);
      if(sum < totalAfterSaleDisc - 0.01) return false;
      if(splitPayments.some(p=> !p.amount || Number(p.amount)<=0)) return false;
      if(splitPayments.some(p=> p.method!=='CASH' && !p.reference.trim())) return false;
      if(splitPayments.some(p=> p.method==='CASH') && !hasOpenSession) return false;
      if(splitPayments.length===0) return false;
      return true;
    }
    if(paymentMethod==='CASH'){
      const recv=Number(amountReceived||0);
      if(!amountReceived || recv < totalAfterSaleDisc - 0.01) return false;
      if(!hasOpenSession) return false;
    }
    if(paymentMethod!=='CASH' && !paymentRef.trim()) return false;
    return true;
  })();

  const hold=async()=>{
    if(!cart.length || !branchId) return;
    try{
      const op=crypto.randomUUID();
      let itemsForHold: any;
      if(saleDiscount>0 && subtotal>0){
        let rem=saleDiscount;
        itemsForHold = cart.map((c, idx)=>{
          const lineDisc = c.discount_type==='percent' ? Math.round(c.quantity*c.unit_price*(c.discount/100)*100)/100 : c.discount;
          const lineTotal=c.quantity*c.unit_price - lineDisc;
          const share= idx===cart.length-1 ? Math.round(rem*100)/100 : Math.round((lineTotal/subtotal)*saleDiscount*100)/100;
          rem=Math.round((rem-share)*100)/100;
          return {product_id:c.product_id, quantity:c.quantity, discount: Math.round((lineDisc+share)*100)/100, discount_type:'fixed'};
        });
      } else itemsForHold = cart.map(c=>({product_id:c.product_id, quantity:c.quantity, discount:c.discount, discount_type:c.discount_type}));
      const payload={ branch_id:branchId, items: itemsForHold, payments:[{method:'CASH',amount: totalAfterSaleDisc}], held:true, operation_id: op };
      const r=await fetch("/api/sales",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const j=await r.json();
      if(!r.ok) throw new Error(j.error ?? 'Hold failed');
      setHeld(h=>[...h, j.sale]);
      setCart([]); setSaleDiscount(0); setSplitPayments([]); setSplitMode(false);
    }catch(e:any){ alert(e.message); }
  };

  const resumeHeld=async(sale:any)=>{
    try{
      const r:any = await cachedFetch(`/api/sales?id=${sale.id}`);
      const items:any[] = r.sale_items ?? r.items ?? sale.sale_items ?? [];
      // map to cart
      setCart(items.map((it:any)=>{
        const prod=products.find(p=>p.id===it.product_id);
        return { product_id:it.product_id, name: prod?.name ?? it.product_name_snapshot ?? it.products?.name ?? it.product_id?.slice(0,8) ?? "Deleted product", quantity: it.quantity, unit_price: it.unit_price, discount: it.discount ?? 0, generic: prod?.generic_name };
      }));
      // delete held? keep until completed then cancel via API delete? For now remove from held list and call cancel
      await fetch("/api/sales",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:'void', sale_id: sale.id, reason:'Resume held - will re-create'})}).catch(()=>{});
      setHeld(h=>h.filter(x=>x.id!==sale.id));
      setShowHeld(false);
    }catch(e:any){ alert(e.message); }
  };
  const cancelHeld=async(id:string)=>{
    try{
      const r=await fetch(`/api/sales`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:'void', sale_id:id, reason:'Cancelled held sale'})});
      if(!r.ok){ // fallback delete via held endpoint not exist; try direct via cash? remove locally
      }
      setHeld(h=>h.filter(x=>x.id!==id));
    }catch(e:any){ alert((e as any).message); }
  };

  const syncNow=async()=>{
    setSyncing(true);
    try{ await processSyncQueue(); setPendingCount(await countOwnedQueueStatus("pending")); } finally{ setSyncing(false); }
  };

  const openPay=()=>{
    if(typeof window!=='undefined' && window.matchMedia('(min-width: 768px)').matches) setShowPay(true);
    else setShowMobilePay(true);
  };

  const checkout=async()=>{
    if(busy) return;
    if(!cart.length || !branchId) return;
    setBusy(true);
    const op=crypto.randomUUID();
    // distribute sale-level discount proportionally as fixed discounts so server total matches totalAfterSaleDisc
    let itemsForPayload: Array<{product_id:string; quantity:number; discount:number; discount_type:'fixed'|'percent'}>;
    if(saleDiscount>0 && subtotal>0){
      let remaining=saleDiscount;
      itemsForPayload = cart.map((c, idx)=>{
        const lineDiscFixed = c.discount_type==='percent' ? Math.round(c.quantity*c.unit_price*(c.discount/100)*100)/100 : c.discount;
        const lineTotal = c.quantity*c.unit_price - lineDiscFixed;
        const share = idx===cart.length-1 ? Math.round(remaining*100)/100 : Math.round((lineTotal/subtotal)*saleDiscount*100)/100;
        remaining = Math.round((remaining - share)*100)/100;
        const totalDisc = Math.round((lineDiscFixed + share)*100)/100;
        return { product_id:c.product_id, quantity:c.quantity, discount: totalDisc, discount_type: 'fixed' as const };
      });
    } else {
      itemsForPayload = cart.map(c=>({product_id:c.product_id, quantity:c.quantity, discount:c.discount, discount_type:c.discount_type ?? 'fixed'}));
    }
    let paymentsForPayload: Array<{method:'CASH'|'MOBILE_MONEY'|'CARD'|'BANK'|'OTHER'; amount:number; reference?:string}>;
    if(splitMode && splitPayments.length){
      paymentsForPayload = splitPayments.map(p=>({ method:p.method, amount: Math.round(Number(p.amount||0)*100)/100, reference: p.method!=='CASH' ? p.reference || undefined : undefined }));
    } else {
      paymentsForPayload = [{method:paymentMethod, amount: Math.round(totalAfterSaleDisc*100)/100, reference: paymentMethod!=='CASH' ? paymentRef || undefined : undefined}];
    }
    const payload={
      branch_id: branchId,
      customer_id: selectedCustomer?.id || undefined,
      items: itemsForPayload,
      payments: paymentsForPayload,
      operation_id: op,
      sold_at: new Date().toISOString()
    };
    // Offline queue — build a local pending receipt so the cashier sees & prints it now.
    if(!isOnline){
      try{
        await queuePosSale(payload as any, op);
        // Mirror online behaviour while offline: reserve the sold units locally so the
        // POS grid, Inventory and Products pages all show the reduced stock.
        await applyOfflineSaleStockAdjustment(payload.items, branchId);
        setProducts(prev => applyOfflineProductDecrement(prev, payload.items, expiryWarningDays));
        setPendingCount(await countOwnedQueueStatus("pending"));
        const now=new Date().toISOString();
        const localSale:any = {
          id: `pending-${op}`,
          sale_number: `PENDING-${op.slice(0,8).toUpperCase()}`,
          sold_at: now,
          status: "PENDING_SYNC",
          total: totalAfterSaleDisc,
          subtotal,
          branch_id: branchId,
          customer_id: selectedCustomer?.id ?? null,
          operation_id: op,
        };
        const localItems = cart.map((c:any)=>{
          const lineDisc = c.discount_type==='percent' ? Math.round(c.quantity*c.unit_price*c.discount/100*100)/100 : c.discount;
          const lineTotal = Math.round((c.quantity*c.unit_price - lineDisc)*100)/100;
          return { product_id:c.product_id, name:c.name, quantity:c.quantity, qty:c.quantity, unit_price:c.unit_price, discount: lineDisc, tax:0, batch_id:null, subtotal: lineTotal };
        });
        const paySummary = (splitMode && splitPayments.length) ? splitPayments.map(p=>`${p.method}:${formatUGX(Number(p.amount))}${p.reference?`(${p.reference})`:''}`).join(' + ') : paymentMethod;
        setReceiptData({ sale: localSale, items: localItems, total: totalAfterSaleDisc, subtotal, discount: saleDiscount, branchId, paymentMethod: paySummary, change, customer: selectedCustomer?.name, offlinePending: true });
        setShowSaleSuccess(false);
        setCart([]); setSaleDiscount(0); setShowPay(false); setShowMobilePay(false); setAmountReceived(""); setPaymentRef(""); setSplitPayments([]); setSplitMode(false);
      }catch(e:any){ alert('Queue failed: '+e.message); }
      setBusy(false);
      return;
    }
    try{
      const r=await fetch("/api/sales",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const j=await r.json();
      if(!r.ok) {
        const msg=j.error ?? 'Sale failed';
        if(/cash session/i.test(msg)){ alert(msg + ' — Open cash session first'); }
        else if(/insufficient|stock|expired/i.test(msg)){ alert('Unable to complete sale. '+msg+' Please review cart.'); }
        else throw new Error(msg);
        setBusy(false);
        return;
      }
      // server returns allocations in items
      const saleItems = j.items ?? cart.map(c=>({ ...c, batch_id: null }));
      const paySummary = splitMode && splitPayments.length ? splitPayments.map(p=>`${p.method}:${formatUGX(Number(p.amount))}${p.reference?`(${p.reference})`:''}`).join(' + ') : paymentMethod;
      setReceiptData({ sale: j.sale, items: saleItems, total: j.saleTotal ?? totalAfterSaleDisc, subtotal: j.saleSubtotal ?? subtotal, discount: saleDiscount, branchId, paymentMethod: paySummary, change, customer: selectedCustomer?.name });
      setShowSaleSuccess(true);
      setCart([]); setSaleDiscount(0); setShowPay(false); setShowMobilePay(false); setAmountReceived(""); setPaymentRef(""); setSplitPayments([]); setSplitMode(false);
      // refresh products (stock)
      fetchProducts(branchId);
      setPendingCount(await countOwnedQueueStatus("pending"));
    }catch(e:any){
      // Network failure mid-transaction (e.g. went offline after mount): queue the
      // sale as pending so nothing is lost. Server re-validates via operation_id.
      const isNetErr = e instanceof TypeError || /failed to fetch|network error|load failed|fetch failed/i.test(String(e?.message ?? e));
      if(isNetErr){
        try{
          await queuePosSale(payload as any, op);
          await applyOfflineSaleStockAdjustment(payload.items, branchId);
          setProducts(prev => applyOfflineProductDecrement(prev, payload.items, expiryWarningDays));
          setPendingCount(await countOwnedQueueStatus("pending"));
          const now=new Date().toISOString();
          const localSale:any = {
            id: `pending-${op}`,
            sale_number: `PENDING-${op.slice(0,8).toUpperCase()}`,
            sold_at: now,
            status: "PENDING_SYNC",
            total: totalAfterSaleDisc,
            subtotal,
            branch_id: branchId,
            customer_id: selectedCustomer?.id ?? null,
            operation_id: op,
          };
          const localItems = cart.map((c:any)=>{
            const lineDisc = c.discount_type==='percent' ? Math.round(c.quantity*c.unit_price*c.discount/100*100)/100 : c.discount;
            const lineTotal = Math.round((c.quantity*c.unit_price - lineDisc)*100)/100;
            return { product_id:c.product_id, name:c.name, quantity:c.quantity, qty:c.quantity, unit_price:c.unit_price, discount: lineDisc, tax:0, batch_id:null, subtotal: lineTotal };
          });
          const paySummary = (splitMode && splitPayments.length) ? splitPayments.map(p=>`${p.method}:${formatUGX(Number(p.amount))}${p.reference?`(${p.reference})`:''}`).join(' + ') : paymentMethod;
          setReceiptData({ sale: localSale, items: localItems, total: totalAfterSaleDisc, subtotal, discount: saleDiscount, branchId, paymentMethod: paySummary, change, customer: selectedCustomer?.name, offlinePending: true });
          setShowSaleSuccess(false);
          setCart([]); setSaleDiscount(0); setShowPay(false); setShowMobilePay(false); setAmountReceived(""); setPaymentRef(""); setSplitPayments([]); setSplitMode(false);
        }catch(e2:any){ alert('Queue failed: '+e2.message); }
      } else {
        alert(e.message + " — if offline, sale queued. Check Sync Center. Duplicate prevented via operation_id.");
      }
    }
    setBusy(false);
  };

  // Workflow B — prepare a bill for the cashier. No stock is decremented and no
  // second sale is created; the cashier completes the exact bill on the same
  // `sales` row. Online-only by design (server-confirmed bills).
  const submitBillToCashier=async()=>{
    if(busy) return;
    if(!cart.length || !branchId) return;
    if(!isOnline){
      alert("Submitting a bill requires an internet connection. Reconnect to send this bill to the cashier, or use Hold to keep the cart and complete it later.");
      return;
    }
    setBusy(true);
    const op=crypto.randomUUID();
    let itemsForPayload: Array<{product_id:string; quantity:number; discount:number; discount_type:'fixed'|'percent'}>;
    if(saleDiscount>0 && subtotal>0){
      let remaining=saleDiscount;
      itemsForPayload = cart.map((c, idx)=>{
        const lineDiscFixed = c.discount_type==='percent' ? Math.round(c.quantity*c.unit_price*(c.discount/100)*100)/100 : c.discount;
        const lineTotal = c.quantity*c.unit_price - lineDiscFixed;
        const share = idx===cart.length-1 ? Math.round(remaining*100)/100 : Math.round((lineTotal/subtotal)*saleDiscount*100)/100;
        remaining = Math.round((remaining - share)*100)/100;
        return { product_id:c.product_id, quantity:c.quantity, discount: Math.round((lineDiscFixed + share)*100)/100, discount_type: 'fixed' as const };
      });
    } else {
      itemsForPayload = cart.map(c=>({product_id:c.product_id, quantity:c.quantity, discount:c.discount, discount_type:c.discount_type ?? 'fixed'}));
    }
    try{
      const r=await fetch("/api/sales",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:'submit_bill',
        branch_id: branchId,
        customer_id: selectedCustomer?.id || undefined,
        items: itemsForPayload,
        operation_id: op,
        sold_at: new Date().toISOString(),
      })});
      const j=await r.json();
      if(!r.ok){ alert(j.error ?? 'Submit failed'); setBusy(false); return; }
      const localItems = cart.map((c:any)=>{
        const lineDisc = c.discount_type==='percent' ? Math.round(c.quantity*c.unit_price*c.discount/100*100)/100 : c.discount;
        return { product_id:c.product_id, name:c.name, quantity:c.quantity, qty:c.quantity, unit_price:c.unit_price, discount: lineDisc, tax:0, batch_id:null, subtotal: Math.round((c.quantity*c.unit_price - lineDisc)*100)/100 };
      });
      setReceiptData({
        sale: { ...(j.sale ?? {}), sale_number: j.sale?.sale_number ?? j.sale_number, status: 'AWAITING_PAYMENT' },
        items: (j.items && j.items.length) ? j.items : localItems,
        total: j.billTotal ?? j.total ?? totalAfterSaleDisc,
        subtotal: j.billSubtotal ?? j.subtotal ?? subtotal,
        discount: saleDiscount,
        branchId,
        paymentMethod: 'Awaiting cashier',
        change: 0,
        customer: selectedCustomer?.name,
        awaitingPayment: true,
      });
      setShowSaleSuccess(false);
      setCart([]); setSaleDiscount(0); setSplitPayments([]); setSplitMode(false);
      setShowPay(false); setShowMobilePay(false); setAmountReceived(""); setPaymentRef("");
      await fetchProducts(branchId);
    }catch(e:any){ alert(e.message); }
    setBusy(false);
  };

  const ProductCard=({product}:{product:Product})=>{
    const expInfo = product.batches?.[0] ? expiryLabel(product.batches.find(b=> Number(b.quantity_available)>0 && new Date(b.expiry_date)>new Date())?.expiry_date ?? '', expiryWarningDays) : null;
    const isExpired = product.expiry_status==='expired';
    const isOut = product.stock===0 || product.expiry_status==='out';
    return (
      <button aria-label={product.name} onClick={()=>addToCart(product)} disabled={isOut || isExpired} className="flex flex-col items-start p-3 rounded-lg border bg-card hover:bg-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-left w-full focus-visible:ring-2 focus-visible:ring-ring">
        <p className="font-medium text-sm line-clamp-2 leading-tight">{product.name}</p>
        {product.generic_name && <p className="text-xs text-muted-foreground">{product.generic_name}</p>}
        <p className="text-xs text-muted-foreground truncate w-full">{product.sku}{product.barcode ? ` · ${product.barcode}`:''}</p>
        <p className="text-base font-bold mt-1">{product.price ? formatUGX(product.price) : '—'}</p>
        <div className="flex flex-wrap gap-1 mt-1">
          {isOut && <Badge variant="destructive">OUT OF STOCK</Badge>}
          {isExpired && <Badge variant="destructive">NOT FOR SALE — expired</Badge>}
          {product.expiry_status==='near' && expInfo && <Badge variant="warning">⚠ Expires in {product.near_expiry_days}d</Badge>}
          {!isOut && !isExpired && product.expiry_status!=='near' && <Badge variant={product.stock<10?"destructive":"secondary"}>Stock: {product.stock}</Badge>}
          {product.fefo_batch && !isExpired && !isOut && <Badge variant="outline" className="text-[11px]">FEFO: {product.fefo_batch.batch_number}</Badge>}
        </div>
      </button>
    );
  };

  if(receiptData){
    const pendingReceipt = !!receiptData.offlinePending;
    const awaiting = !!receiptData.awaitingPayment;
    return (
      <>
      <Dialog open={showSaleSuccess && !pendingReceipt && !awaiting} onOpenChange={setShowSaleSuccess}>
        <DialogContent className="relative max-w-md overflow-hidden border-emerald-200 text-center">
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            {SALE_CONFETTI.map((c,i)=>(
              <span key={i} className="sale-confetti absolute -top-6 block rounded-sm" style={{ left:c.left, width:c.width, height:c.height, backgroundColor:c.color, animationDelay:c.delay, animationDuration:c.duration } as React.CSSProperties}/>
            ))}
          </div>
          <div className="sale-success-pop relative z-10">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-8 ring-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/10"><CheckCircle2 className="h-9 w-9"/></div>
            <DialogHeader>
              <DialogTitle className="text-center text-2xl text-emerald-700 dark:text-emerald-300">Congratulations!</DialogTitle>
              <DialogDescription className="text-center">Sale completed successfully.</DialogDescription>
            </DialogHeader>
            <div className="mt-4 rounded-lg border bg-emerald-50/60 p-3 text-sm dark:bg-emerald-950/20">
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Receipt</span><span className="font-semibold">#{receiptData.sale.sale_number}</span></div>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Total</span><span className="font-bold">{formatUGX(Number(receiptData.total||0))}</span></div>
            </div>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={()=>setShowSaleSuccess(false)}>View Receipt</Button>
              <Button className="flex-1" onClick={()=>{setShowSaleSuccess(false); setReceiptData(null); setSelectedCustomer(null);}}>New Sale</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <div className="max-w-md mx-auto p-4 space-y-4">
        <div className="text-center py-2">
          <p className={`text-sm font-semibold flex items-center justify-center gap-2 ${awaiting ? "text-blue-600" : pendingReceipt ? "text-amber-600" : "text-green-600"}`}>{awaiting ? <>✓ Bill submitted to cashier</> : pendingReceipt ? <>✓ Sale queued offline</> : <>✓ Sale Completed</>}</p>
          <p className="text-xs text-muted-foreground">{awaiting ? 'Bill' : 'Receipt'} #{receiptData.sale.sale_number}{pendingReceipt ? ` · will sync automatically` : ''}</p>
          {awaiting && <p className="text-xs text-blue-600 mt-1">Awaiting payment. The cashier will collect payment and complete this sale. Stock is deducted only at payment.</p>}
          {pendingReceipt && <p className="text-xs text-amber-600 mt-1">This receipt is a local preview. The sale will sync when you are back online — server re-validates stock and FEFO.</p>}
        </div>
        <Receipt
          organization={{name: organization?.name ?? orgSettings?.receipt_header?.split('\n')[0] ?? "", address: organization?.address, phone: organization?.phone, registration_number: organization?.registration_number}}
          branch={{name: branches.find(b=>b.id===receiptData.branchId)?.name ?? "Main Branch"}}
          receipt_number={receiptData.sale.sale_number}
          sold_at={receiptData.sale.sold_at ?? new Date().toISOString()}
          cashier={cashierName}
          salesperson={awaiting ? cashierName : undefined}
          awaiting_payment={awaiting || undefined}
          customer={receiptData.customer}
          items={receiptData.items.map((it:any)=>({ name: it.name ?? products.find(p=>p.id===it.product_id)?.name ?? it.product_name_snapshot ?? it.product_id?.slice(0,8) ?? "Deleted product", quantity: it.quantity ?? it.qty, unit_price: it.unit_price, discount: it.discount ?? 0, tax: it.tax ?? 0, subtotal: it.subtotal ?? Math.round(((it.quantity??it.qty))*it.unit_price - (it.discount??0)) }))}
          subtotal={receiptData.subtotal}
          discount={receiptData.discount ?? 0}
          tax={0}
          total={receiptData.total}
          payment_method={receiptData.paymentMethod}
          footer={orgSettings?.receipt_footer ?? "Thank you! Return within 24hrs with receipt. Batch/expiry traceable."}
        />
        {/* batch/expiry traceability */}
        <div className="text-xs text-muted-foreground border rounded p-2 bg-muted/20">
          <p className="font-medium">Traceability (FEFO):</p>
          {receiptData.items.map((it:any,i:number)=>{
            const p=products.find(pp=>pp.id===it.product_id);
            const b=it.batch_id ? p?.batches?.find(bb=>bb.id===it.batch_id) : null;
            return <p key={i}>{it.name ?? it.product_name_snapshot ?? it.product_id?.slice(0,8) ?? "Deleted product"} — Batch: {b?.batch_number ?? it.batch_id ?? 'FEFO auto'} {b?.expiry_date ? `· Exp: ${new Date(b.expiry_date).toLocaleDateString()}` : ''} — Qty {it.quantity??it.qty}</p>;
          })}
        </div>
        <div className="flex gap-2">
          <Button onClick={printReceipt} className="flex-1"><ReceiptIcon className="h-4 w-4 mr-2"/>Print (58/80mm)</Button>
          <Button variant="outline" onClick={()=>{setShowSaleSuccess(false); setReceiptData(null); setSelectedCustomer(null);}} className="flex-1">New Sale</Button>
        </div>
      </div>
      </>
    );
  }

  const totalItems = cart.reduce((s,x)=>s+x.quantity,0);

  return (
    <div className="flex h-full flex-col overflow-y-auto pb-16 md:pb-0">
      {/* POS HEADER */}
      <div className="border-b bg-card">
        <div className="flex flex-wrap gap-1.5 sm:gap-2 items-center justify-between px-2 sm:px-3 py-1.5 sm:py-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <h1 className="font-bold text-sm sm:text-lg">MediFlow IQ POS</h1>
            <span className="hidden sm:inline-flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-4 w-4"/>{branches.find(b=>b.id===branchId)?.name ?? 'Select branch'}</span>
            <span className="hidden md:inline text-xs text-muted-foreground">Cashier — Register 01</span>
            {cashSession ? <Badge variant="secondary">Session OPEN</Badge> : pendingSessionOpen ? <Badge variant="warning">Session queued</Badge> : <Badge variant="destructive">No cash session</Badge>}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <div className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-3 py-0.5 sm:py-1 text-[10px] sm:text-xs font-medium ${!isOnline ? 'bg-amber-100 text-amber-800' : syncing ? 'bg-yellow-100 text-yellow-800' : syncError ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-700'}`}>
              {!isOnline ? <><WifiOff className="h-3 w-3"/> OFFLINE</> : syncing ? <><RefreshCw className="h-3 w-3 animate-spin"/> SYNCING</> : syncError ? <>🔴 SYNC ERROR</> : <><Wifi className="h-3 w-3"/> ONLINE</>}
            </div>
            {pendingCount>0 && <Badge variant="warning">{pendingCount} pending sync</Badge>}
            {failedCount>0 && <Badge variant="destructive">{failedCount} failed</Badge>}
            {syncError ? <span className="text-xs text-destructive max-w-[120px] sm:max-w-[180px] truncate hidden sm:inline" title={syncError}>{syncError}</span> : !isOnline && <span className="text-xs text-muted-foreground hidden sm:inline">Sales will sync when connection returns</span>}
            {failedCount>0 && <a href="/sync" className="text-xs underline text-destructive">View in Sync Center →</a>}
          </div>
        </div>
        <div className="flex gap-2 px-2 py-1.5 border-t bg-muted/20 items-center flex-wrap">
          <Select aria-label="Branch" value={branchId} onChange={e=>setBranchId(e.target.value)} className="w-full max-w-[160px] sm:max-w-[220px]">
            <option value="">Select branch</option>
            {branches.map((b:any)=><option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
          </Select>
          <span className="text-xs text-muted-foreground hidden lg:inline">Server determines price/stock — browser preview only • FEFO auto • Expired blocked</span>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={syncNow} disabled={!isOnline || syncing}>{syncing ? <RefreshCw className="h-4 w-4 animate-spin"/> : <RefreshCw className="h-4 w-4"/>} Sync Now</Button>
            <Button variant="outline" size="sm" onClick={()=>setShowHeld(true)}>Held ({held.length})</Button>
          </div>
        </div>
        {/* cash session banner */}
        {paymentMethod==='CASH' && !hasOpenSession && branchId && (
          <div className="bg-amber-50 border-t border-amber-200 text-amber-800 text-sm px-4 py-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0"/> {pendingSessionOpen ? "A session open is queued offline — cash sales will be recorded and sync with the session." : "No active cash session for this branch — open a session before cash sales."}</span>
            {!pendingSessionOpen && <Button size="sm" variant="outline" onClick={()=> window.location.href='/cash'}>Open Cash Session</Button>}
          </div>
        )}
        {failedCount>0 && (
          <div className="bg-red-50 border-t border-red-200 text-red-800 text-sm px-4 py-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4"/>{failedCount} sale{failedCount>1?'s':''} failed to sync — {syncError}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={syncNow} disabled={!isOnline || syncing}>Retry Now</Button>
              <Button size="sm" variant="ghost" onClick={()=> window.location.href='/sync'}>Sync Center</Button>
            </div>
          </div>
        )}
        {!isOnline && <div className="bg-amber-500 text-white text-center text-sm py-1 flex items-center justify-center gap-2"><WifiOff className="h-4 w-4"/>OFFLINE — sales will queue locally with idempotency, will sync when online. Check Sync Center.</div>}
      </div>

      {/* MAIN LAYOUT: desktop two panes, mobile stacked */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Left: search + products */}
        <div className="md:flex-1 flex flex-col md:border-r min-h-0 min-w-0">
          <div className="p-3 sm:p-4 border-b space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/>
              <Input ref={searchRef} placeholder="Search name / generic / brand / SKU / barcode — scan or type, Enter to sell (Ctrl+K)" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} onKeyDown={e=>{
                if(e.key==='Enter'){
                  e.preventDefault();
                  // Exact scan barcodes are handled by the auto-add effect below,
                  // so Enter on a fresh scan never double-adds.
                  const q=searchQuery.trim();
                  const exactBarcode = q.length>=4 ? products.find(p=>p.barcode && p.barcode.toLowerCase()===q.toLowerCase()) : undefined;
                  if(exactBarcode) return;
                  const top = displayList[0];
                  if(top){ addToCart(top); setSearchQuery(""); searchRef.current?.focus(); }
                }
              }} className="pl-9 pr-3 sm:pr-20" aria-label="Search products"/>
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hidden sm:inline border px-1.5 py-0.5 rounded bg-muted">Ctrl K</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              <Button variant={categoryFilter==="all"?"default":"outline"} size="sm" onClick={()=>setCategoryFilter("all")}>All</Button>
              {categories.map((c:any)=><Button key={c.id} variant={categoryFilter===c.id?"default":"outline"} size="sm" onClick={()=>setCategoryFilter(c.id)}>{c.name}</Button>)}
              {categories.length===0 && <span className="text-xs text-muted-foreground py-1">No categories</span>}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 sm:p-4">
            {loading ? <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">{[...Array(8)].map((_,i)=><Skeleton key={i} className="h-28 rounded-lg"/>)}</div>
            : usingCatalogSearch && <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">{remoteSearching ? <RefreshCw className="h-3.5 w-3.5 animate-spin"/> : <Search className="h-3.5 w-3.5"/>}{remoteSearching ? "Searching full catalog…" : `Matched ${displayList.length} from full catalog — not on this shelf. Tap or Enter to sell.`}</div>}
            {!loading && displayList.length===0 ? <div className="py-12 text-center text-muted-foreground"><Search className="h-10 w-10 mx-auto mb-3 opacity-30"/><p>Product not found</p><p className="text-sm">Try name, generic, brand, SKU or barcode</p></div>
            : <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">{displayList.map(p=> <ProductCard key={p.id} product={p}/>)}</div>}
          </div>
        </div>

        {/* Right: cart — hidden on mobile, use bottom sheet instead */}
        <div className="hidden md:flex md:w-[380px] lg:w-[420px] flex-col bg-card border-t md:border-t-0">
          <div className="px-3 sm:px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0">
            <h2 className="font-semibold flex items-center gap-2"><ShoppingCart className="h-5 w-5"/>Cart ({totalItems} items)</h2>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" onClick={hold} disabled={!cart.length}> <Pause className="h-4 w-4 mr-1"/>Hold</Button>
              <Button variant="ghost" size="sm" onClick={()=> cart.length && setShowClear(true)} disabled={!cart.length}><Trash2 className="h-4 w-4"/></Button>
              {held.length>0 && <Badge>{held.length} held</Badge>}
            </div>
          </div>

          {/* customer */}
          <div className="px-3 sm:px-4 py-1.5 border-b flex items-center justify-between gap-2 shrink-0">
            <button onClick={()=>setShowCustomer(true)} className="flex items-center gap-2 text-sm hover:bg-accent rounded px-2 py-1 w-full text-left">
              <User className="h-4 w-4 text-muted-foreground"/>
              <span className="truncate">{selectedCustomer ? `${selectedCustomer.name} ${selectedCustomer.phone ? '· '+selectedCustomer.phone : ''}` : 'Walk-in Customer'}</span>
              <Badge variant="outline" className="ml-auto">Change</Badge>
            </button>
            {selectedCustomer && <Button variant="ghost" size="icon" className="h-7 w-7" onClick={()=>setSelectedCustomer(null)}><X className="h-4 w-4"/></Button>}
          </div>

          <div className="p-2 sm:p-3">
            {cart.length===0 ? <div className="flex flex-col items-center justify-center h-full text-muted-foreground py-8"><ShoppingCart className="h-12 w-12 mb-3 opacity-20"/><p>Cart empty</p><p className="text-sm">Scan barcode or tap product</p></div>
            : <div className="space-y-3">
                {cart.map(it=>{
                  const p=products.find(pp=>pp.id===it.product_id);
                  const lineDisc = it.discount_type==='percent' ? Math.round(it.quantity*it.unit_price*it.discount/100*100)/100 : it.discount;
                  const lineTotal = Math.round((it.quantity*it.unit_price - lineDisc)*100)/100;
                  return (
                    <div key={it.product_id} className="flex flex-col gap-2 p-2 rounded-lg border bg-background">
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">{it.name}</p>
                          {it.generic && <p className="text-xs text-muted-foreground truncate">{it.generic}</p>}
                          <p className="text-xs text-muted-foreground">{formatUGX(it.unit_price)} each {p?.fefo_batch ? `· FEFO ${p.fefo_batch.batch_number} · Exp ${new Date(p.fefo_batch.expiry_date).toLocaleDateString()}`:''}</p>
                          {p?.expiry_status==='near' && <p className="text-xs text-amber-600 flex items-center gap-1"><Clock className="h-3 w-3"/> Expires in {p.near_expiry_days}d</p>}
                        </div>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive shrink-0" onClick={()=>removeItem(it.product_id)} aria-label="Remove"><Trash2 className="h-4 w-4"/></Button>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button variant="outline" size="icon" className="h-8 w-8" onClick={()=>updateQty(it.product_id,-1)} aria-label="Decrease quantity"><Minus className="h-4 w-4"/></Button>
                        <Input type="number" min={1} step={1} inputMode="numeric" value={it.quantity} onChange={e=>setQtyFromInput(it.product_id, e.target.value)} onBlur={(e)=>{ if(e.target.value.trim()==='' || Number(e.target.value)<=0) setQtyFromInput(it.product_id,'1'); }} className="w-16 text-center h-8" aria-label="Quantity" title="Type quantity or use +/-" />
                        <Button variant="outline" size="icon" className="h-8 w-8" onClick={()=>updateQty(it.product_id,1)} aria-label="Increase quantity"><Plus className="h-4 w-4"/></Button>
                        <div className="ml-auto text-right">
                          <p className="font-medium text-sm">{formatUGX(lineTotal)}</p>
                          {lineDisc>0 && <p className="text-xs text-green-600">-{formatUGX(lineDisc)} discount</p>}
                        </div>
                      </div>
                      <div className="flex gap-2 items-center flex-wrap">
                        <Input placeholder="Discount" type="number" value={it.discount===0?'':String(it.discount)} onChange={e=>updateLineDiscount(it.product_id, e.target.value, it.discount_type)} className="h-8 text-xs min-w-0 basis-16 flex-1 md:flex-none md:basis-auto" aria-label="Line discount"/>
                        <Select value={it.discount_type??'fixed'} onChange={e=>updateLineDiscount(it.product_id, String(it.discount), e.target.value as any)} className="w-20 md:w-24 h-8 text-xs">
                          <option value="fixed">UGX</option>
                          <option value="percent">%</option>
                        </Select>
                        <Button variant="ghost" size="sm" onClick={()=>setShowBatch(it)} className="h-8 text-xs px-2 ml-auto"><Eye className="h-3 w-3 md:mr-1"/>Batch</Button>
                      </div>
                    </div>
                  );
                })}
              </div>}
          </div>

          {/* totals — fixed, never compressed or cut off */}
          <div className="border-t p-2 sm:p-3 space-y-2 bg-muted/10 shrink-0">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatUGX(subtotal)}</span></div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-muted-foreground">Sale discount</span>
                <Input type="number" value={saleDiscount===0?'':String(saleDiscount)} onChange={e=>setSaleDiscount(Number(e.target.value)||0)} placeholder="0" className="w-24 h-8 text-right"/>
              </div>
              <div className="flex justify-between font-bold text-base border-t pt-2"><span>TOTAL</span><span>{formatUGX(totalAfterSaleDisc)}</span></div>
              {paymentMethod==='CASH' && amountReceived && <div className="flex justify-between text-sm"><span>Change</span><span className="font-medium text-green-600">{formatUGX(change)}</span></div>}
            </div>
            {separateCheckout ? (
              <div className="rounded border bg-muted/10 p-2 text-xs text-muted-foreground flex items-start gap-2">
                <User className="h-4 w-4 mt-0.5 shrink-0"/>
                <span>Separate checkout is enabled — this prepares a bill for the cashier to collect payment{handoverRequired ? ' and confirm handover' : ''}. No stock is deducted and no payment is taken here.</span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Button variant={paymentMethod==='CASH'?"default":"outline"} size="sm" onClick={()=>setPaymentMethod('CASH')}><Banknote className="h-4 w-4 mr-1"/>Cash</Button>
                  <Button variant={paymentMethod==='MOBILE_MONEY'?"default":"outline"} size="sm" onClick={()=>setPaymentMethod('MOBILE_MONEY')}><Smartphone className="h-4 w-4 mr-1"/>Mobile</Button>
                  <Button variant={paymentMethod==='CARD'?"default":"outline"} size="sm" onClick={()=>setPaymentMethod('CARD')}><CreditCard className="h-4 w-4 mr-1"/>Card</Button>
                </div>
                {/* inline payment fields for desktop */}
                {paymentMethod==='CASH' ? (
                  <Input placeholder="Amount received (UGX)" type="number" value={amountReceived} onChange={e=>setAmountReceived(e.target.value)} className="h-10" aria-label="Amount received"/>
                ) : (
                  <Input placeholder="Transaction reference" value={paymentRef} onChange={e=>setPaymentRef(e.target.value)} className="h-10" aria-label="Reference"/>
                )}
              </>
            )}
<div className="flex gap-2">
                  <Button className="flex-1 h-12 text-base" size="lg" disabled={!cart.length || busy} onClick={separateCheckout ? submitBillToCashier : openPay}>{busy?"Processing...":(separateCheckout ? `Submit Bill — ${formatUGX(totalAfterSaleDisc)}` : `Complete Sale — ${formatUGX(totalAfterSaleDisc)}`)}</Button>
                </div>
            <p className="text-xs text-muted-foreground text-center">Enter validates • Esc closes dialogs • FEFO auto • Server price authoritative</p>
          </div>
        </div>
      </div>

      {/* Mobile cart bar + sheet — fixed bottom */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-20 bg-card border-t px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-xs text-muted-foreground">{totalItems} item{totalItems!==1?'s':''}</p>
          <p className="font-bold text-sm truncate">{formatUGX(totalAfterSaleDisc)}</p>
        </div>
        <Sheet open={showMobilePay} onOpenChange={setShowMobilePay}>
          <Button size="sm" disabled={!cart.length} onClick={()=>setShowMobilePay(true)} className="shrink-0">
            <ShoppingCart className="h-4 w-4 mr-1"/>View Cart
          </Button>
          <SheetContent side="bottom" className="h-[92dvh] flex flex-col">
            <div className="pb-3 pr-10 border-b shrink-0 flex items-center justify-between gap-2">
              <SheetTitle className="text-base">Cart ({totalItems} items)</SheetTitle>
              <div className="flex items-center gap-1.5">
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={hold} disabled={!cart.length}><Pause className="h-3.5 w-3.5 mr-1"/>Hold</Button>
                <Button variant="ghost" size="sm" className="h-8 w-8 text-destructive p-0" onClick={()=> cart.length && setShowClear(true)} disabled={!cart.length}><Trash2 className="h-3.5 w-3.5"/></Button>
                {held.length>0 && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={()=>{ setShowMobilePay(false); setShowHeld(true); }}><Clock className="h-3.5 w-3.5 mr-1"/>{held.length}</Button>}
              </div>
            </div>
            {/* Scrollable cart */}
            <div className="flex-1 overflow-y-auto py-2 space-y-2 min-h-0">
              {/* customer selector */}
              <button onClick={()=>setShowCustomer(true)} className="flex items-center gap-2 text-sm w-full text-left py-1.5 rounded hover:bg-accent">
                <User className="h-4 w-4 text-muted-foreground shrink-0"/>
                <span className="truncate">{selectedCustomer ? `${selectedCustomer.name}${selectedCustomer.phone ? ' · '+selectedCustomer.phone : ''}` : 'Walk-in Customer'}</span>
                <Badge variant="outline" className="ml-auto shrink-0">Change</Badge>
              </button>
              {cart.length===0 ? (
                <div className="flex flex-col items-center justify-center h-full text-muted-foreground py-8">
                  <ShoppingCart className="h-10 w-10 mb-2 opacity-20"/><p>Cart empty</p>
                </div>
              ) : cart.map(it=>{
                const p=products.find(pp=>pp.id===it.product_id);
                const lineDisc = it.discount_type==='percent' ? Math.round(it.quantity*it.unit_price*it.discount/100*100)/100 : it.discount;
                const lineTotal = Math.round((it.quantity*it.unit_price - lineDisc)*100)/100;
                return (
                  <div key={it.product_id} className="flex flex-col gap-1.5 p-2 rounded-lg border bg-background">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{it.name}</p>
                        {it.generic && <p className="text-xs text-muted-foreground truncate">{it.generic}</p>}
                        <p className="text-xs text-muted-foreground">{formatUGX(it.unit_price)} each {p?.fefo_batch ? `· FEFO ${p.fefo_batch.batch_number} · Exp ${new Date(p.fefo_batch.expiry_date).toLocaleDateString()}`:''}</p>
                        {p?.expiry_status==='near' && <p className="text-xs text-amber-600 flex items-center gap-1"><Clock className="h-3 w-3"/> Expires in {p.near_expiry_days}d</p>}
                      </div>
                      <p className="font-medium text-sm shrink-0">{formatUGX(lineTotal)}</p>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive shrink-0" onClick={()=>removeItem(it.product_id)}><Trash2 className="h-3.5 w-3.5"/></Button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" size="icon" className="h-7 w-7" onClick={()=>updateQty(it.product_id,-1)} aria-label="Decrease quantity"><Minus className="h-3.5 w-3.5"/></Button>
                      <Input type="number" min={1} step={1} inputMode="numeric" value={it.quantity} onChange={e=>setQtyFromInput(it.product_id, e.target.value)} onBlur={(e)=>{ if(e.target.value.trim()==='' || Number(e.target.value)<=0) setQtyFromInput(it.product_id,'1'); }} className="w-14 text-center h-7 text-sm" aria-label="Quantity" title="Type quantity or use +/-" />
                      <Button variant="outline" size="icon" className="h-7 w-7" onClick={()=>updateQty(it.product_id,1)} aria-label="Increase quantity"><Plus className="h-3.5 w-3.5"/></Button>
                      <span className="ml-auto text-xs text-muted-foreground">{formatUGX(it.unit_price)} x {it.quantity}</span>
                    </div>
                    <div className="flex gap-1.5 items-center">
                      <Input placeholder="Discount" type="number" value={it.discount===0?'':String(it.discount)} onChange={e=>updateLineDiscount(it.product_id, e.target.value, it.discount_type)} className="h-7 text-xs min-w-0 flex-1" aria-label="Line discount"/>
                      <Select value={it.discount_type??'fixed'} onChange={e=>updateLineDiscount(it.product_id, String(it.discount), e.target.value as any)} className="w-16 h-7 text-xs">
                        <option value="fixed">UGX</option>
                        <option value="percent">%</option>
                      </Select>
                      <Button variant="ghost" size="sm" onClick={()=>setShowBatch(it)} className="h-7 text-xs px-2"><Eye className="h-3.5 w-3.5 mr-1"/>Batch</Button>
                    </div>
                  </div>
                );
              })}
            </div>
            {/* Sticky totals + payment + checkout */}
            {cart.length>0 && (
              <div className="border-t pt-3 space-y-2.5 shrink-0">
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatUGX(subtotal)}</span></div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground text-xs shrink-0">Sale discount</span>
                    <Input type="number" value={saleDiscount===0?'':String(saleDiscount)} onChange={e=>setSaleDiscount(Number(e.target.value)||0)} placeholder="0" className="w-20 h-8 text-right text-sm"/>
                  </div>
                  <div className="flex justify-between font-bold text-base border-t pt-1"><span>TOTAL</span><span>{formatUGX(totalAfterSaleDisc)}</span></div>
                </div>
                {separateCheckout ? (
                  <p className="text-xs text-muted-foreground rounded border bg-muted/10 p-2">Separate checkout — submits a bill for the cashier.</p>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-1.5">
                      <Button variant={paymentMethod==='CASH'?"default":"outline"} size="sm" className="text-xs h-8" onClick={()=>setPaymentMethod('CASH')}><Banknote className="h-3.5 w-3.5 mr-1"/>Cash</Button>
                      <Button variant={paymentMethod==='MOBILE_MONEY'?"default":"outline"} size="sm" className="text-xs h-8" onClick={()=>setPaymentMethod('MOBILE_MONEY')}><Smartphone className="h-3.5 w-3.5 mr-1"/>Mobile</Button>
                      <Button variant={paymentMethod==='CARD'?"default":"outline"} size="sm" className="text-xs h-8" onClick={()=>setPaymentMethod('CARD')}><CreditCard className="h-3.5 w-3.5 mr-1"/>Card</Button>
                    </div>
                    {paymentMethod==='CASH' ? (
                      <div className="space-y-1.5">
                        <Input placeholder="Amount received" type="number" value={amountReceived} onChange={e=>setAmountReceived(e.target.value)} className="h-9"/>
                        {amountReceived && <p className="text-xs flex justify-between"><span className="text-muted-foreground">Change</span><span className="font-bold text-green-600">{formatUGX(change)}</span></p>}
                      </div>
                    ) : (
                      <Input placeholder="Transaction reference" value={paymentRef} onChange={e=>setPaymentRef(e.target.value)} className="h-9"/>
                    )}
                  </>
                )}
                <Button className="w-full h-11 text-sm font-semibold" disabled={separateCheckout ? (!cart.length || busy) : !canPay} onClick={()=>{ if(separateCheckout){ submitBillToCashier(); } else { checkout(); } }}>{busy?"Processing...":(separateCheckout ? `Submit Bill — ${formatUGX(totalAfterSaleDisc)}` : `Complete Sale — ${formatUGX(totalAfterSaleDisc)}`)}</Button>
                <div className="h-[env(safe-area-inset-bottom)]" />
              </div>
            )}
          </SheetContent>
        </Sheet>
      </div>

      {/* Desktop pay dialog — supports split payments (Cash + Mobile etc.) */}
      <Dialog open={showPay} onOpenChange={setShowPay}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Complete Sale — {formatUGX(totalAfterSaleDisc)}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="rounded border p-3 bg-muted/10 text-sm space-y-1">
              <div className="flex justify-between"><span>Items</span><span>{totalItems}</span></div>
              <div className="flex justify-between"><span>Subtotal</span><span>{formatUGX(subtotal)}</span></div>
              {saleDiscount>0 && <div className="flex justify-between text-green-600"><span>Sale discount</span><span>-{formatUGX(saleDiscount)}</span></div>}
              <div className="flex justify-between font-bold"><span>Total</span><span>{formatUGX(totalAfterSaleDisc)}</span></div>
              {splitMode && <div className="flex justify-between text-xs"><span>Paid (split)</span><span>{formatUGX(splitPayments.reduce((s,p)=>s+Number(p.amount||0),0))} / {formatUGX(totalAfterSaleDisc)}</span></div>}
            </div>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={splitMode} onChange={e=>{ setSplitMode(e.target.checked); if(e.target.checked && splitPayments.length===0){ setSplitPayments([{id:crypto.randomUUID(), method:'CASH', amount:String(totalAfterSaleDisc), reference:''},{id:crypto.randomUUID(), method:'MOBILE_MONEY', amount:'', reference:''}]); } }}/> Split payment (e.g. Cash 20k + Mobile 30k)</label>
            </div>

            {splitMode ? (
              <div className="space-y-3">
                {splitPayments.map((sp, idx)=>(
                  <div key={sp.id} className="border rounded p-2 space-y-2">
                    <div className="flex gap-2">
                      <Select value={sp.method} onChange={e=> setSplitPayments(a=> a.map(x=> x.id===sp.id ? {...x, method:e.target.value as any}:x))} className="w-[140px]"><option value="CASH">Cash</option><option value="MOBILE_MONEY">Mobile Money</option><option value="CARD">Card</option><option value="BANK">Bank</option><option value="OTHER">Other</option></Select>
                      <Input placeholder="Amount" type="number" value={sp.amount} onChange={e=> setSplitPayments(a=> a.map(x=> x.id===sp.id ? {...x, amount:e.target.value}:x))} className="flex-1"/>
                      <Button variant="ghost" size="icon" onClick={()=> setSplitPayments(a=> a.filter(x=>x.id!==sp.id))} disabled={splitPayments.length<=1}><Trash2 className="h-4 w-4"/></Button>
                    </div>
                    {sp.method!=='CASH' && <Input placeholder="Reference (required)" value={sp.reference} onChange={e=> setSplitPayments(a=> a.map(x=> x.id===sp.id ? {...x, reference:e.target.value}:x))}/>}
                    {sp.method==='CASH' && !hasOpenSession && <p className="text-xs text-amber-600 flex items-center gap-1"><AlertTriangle className="h-3 w-3"/> {pendingSessionOpen ? "Session queued offline" : "No cash session"}</p>}
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={()=> setSplitPayments(a=> [...a, {id:crypto.randomUUID(), method:'MOBILE_MONEY', amount:'', reference:''}])}><Plus className="h-4 w-4 mr-1"/>Add payment</Button>
                {splitPayments.reduce((s,p)=>s+Number(p.amount||0),0) < totalAfterSaleDisc -0.01 && <p className="text-xs text-destructive">Sum {formatUGX(splitPayments.reduce((s,p)=>s+Number(p.amount||0),0))} &lt; Total {formatUGX(totalAfterSaleDisc)}</p>}
                {splitPayments.reduce((s,p)=>s+Number(p.amount||0),0) > totalAfterSaleDisc +0.01 && <p className="text-xs text-amber-600">Overpay {formatUGX(splitPayments.reduce((s,p)=>s+Number(p.amount||0),0)-totalAfterSaleDisc)} change {formatUGX(change)}</p>}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Button variant={paymentMethod==='CASH'?"default":"outline"} onClick={()=>setPaymentMethod('CASH')}><Banknote className="h-4 w-4 mr-1"/>Cash</Button>
                  <Button variant={paymentMethod==='MOBILE_MONEY'?"default":"outline"} onClick={()=>setPaymentMethod('MOBILE_MONEY')}><Smartphone className="h-4 w-4 mr-1"/>Mobile Money</Button>
                  <Button variant={paymentMethod==='CARD'?"default":"outline"} onClick={()=>setPaymentMethod('CARD')}><CreditCard className="h-4 w-4 mr-1"/>Card</Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant={paymentMethod==='BANK'?"default":"outline"} size="sm" onClick={()=>setPaymentMethod('BANK')}>Bank</Button>
                  <Button variant={paymentMethod==='OTHER'?"default":"outline"} size="sm" onClick={()=>setPaymentMethod('OTHER')}>Other / Credit</Button>
                </div>
                {paymentMethod==='CASH' ? (
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Amount Received</label>
                    <Input type="number" value={amountReceived} onChange={e=>setAmountReceived(e.target.value)} placeholder="UGX" autoFocus/>
                    <div className="flex justify-between text-sm"><span>Change</span><span className="font-bold text-green-600">{formatUGX(change)}</span></div>
                    {!hasOpenSession && <p className="text-sm text-amber-600 flex items-center gap-1"><AlertTriangle className="h-4 w-4"/> {pendingSessionOpen ? "Session open queued offline — sale will sync with it" : "No open cash session"}</p>}
                    {amountReceived && Number(amountReceived) < totalAfterSaleDisc && <p className="text-sm text-destructive">Received must be ≥ Total</p>}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Transaction Reference {paymentMethod==='OTHER' ? '(optional for credit)' : ''}</label>
                    <Input value={paymentRef} onChange={e=>setPaymentRef(e.target.value)} placeholder="e.g. MTN 123... or credit note"/>
                    <p className="text-xs text-muted-foreground">If OTHER/Credit, validates customer exists. External verification if provider configured; otherwise UNRECONCILED.</p>
                  </div>
                )}
              </>
            )}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={()=>setShowPay(false)}>Cancel (Esc)</Button>
              <Button className="flex-1" disabled={!canPay} onClick={checkout}>{busy?"Completing... — Validating stock & FEFO":"Complete Sale — Enter"}</Button>
            </div>
            <p className="text-xs text-muted-foreground text-center">Enter validates • Esc closes • FEFO auto • Server price authoritative • Idempotent via operation_id</p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Held sales */}
      <Dialog open={showHeld} onOpenChange={setShowHeld}>
        <DialogContent>
          <DialogHeader><DialogTitle>Held Sales — {held.length}</DialogTitle></DialogHeader>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            {held.length===0 ? <p className="text-sm text-muted-foreground py-8 text-center">No held sales</p>
            : held.map((h:any)=>(
              <div key={h.id} className="border rounded p-3 flex items-center justify-between gap-2">
                <div className="text-sm">
                  <p className="font-medium font-mono">{h.sale_number}</p>
                  <p className="text-muted-foreground">{new Date(h.sold_at).toLocaleString()} · {formatUGX(Number(h.total))}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" onClick={()=>resumeHeld(h)}><RotateCcw className="h-4 w-4 mr-1"/>Resume</Button>
                  <Button size="sm" variant="outline" onClick={()=>cancelHeld(h.id)}>Cancel</Button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Customer picker — POS fast create without losing cart */}
      <Dialog open={showCustomer} onOpenChange={setShowCustomer}>
        <DialogContent>
          <DialogHeader><DialogTitle>Select Customer — optional</DialogTitle></DialogHeader>
          <Input placeholder="Search name/phone/email" value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)} autoFocus/>
          <div className="space-y-2 max-h-[32vh] overflow-y-auto">
            <button onClick={()=>{setSelectedCustomer(null); setShowCustomer(false);}} className="w-full text-left border rounded p-3 hover:bg-accent flex items-center justify-between">
              <span>Walk-in Customer</span><Badge variant="secondary">Default</Badge>
            </button>
            {customers.map(c=>(
              <button key={c.id} onClick={()=>{setSelectedCustomer(c); setShowCustomer(false);}} className="w-full text-left border rounded p-3 hover:bg-accent">
                <p className="font-medium">{c.name}</p><p className="text-xs text-muted-foreground">{c.phone ?? ''} {c.email ? `· ${c.email}`:''}</p>
              </button>
            ))}
            {customers.length===0 && customerSearch.trim() && <p className="text-xs text-muted-foreground text-center py-2">No match — create new customer below</p>}
          </div>
          {/* Inline new customer — preserves cart */}
          <div className="border-t pt-3 space-y-2">
            <p className="text-sm font-medium">+ New Customer (fast, returns to cart)</p>
            <NewCustomerInline onCreated={(c:any)=>{ setSelectedCustomer(c); setCustomers(prev=>[...prev, c]); setShowCustomer(false); }} preserveCartNote="Cart preserved — sale continues" />
          </div>
          <Button variant="outline" onClick={()=>setShowCustomer(false)}>Close</Button>
        </DialogContent>
      </Dialog>

      {/* Clear cart confirm */}
      <Dialog open={showClear} onOpenChange={setShowClear}>
        <DialogContent>
          <DialogHeader><DialogTitle>Clear current sale?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This will remove all {totalItems} items.</p>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={()=>setShowClear(false)}>Cancel</Button>
            <Button variant="destructive" onClick={clearCart}>Clear</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Batch details */}
      <Dialog open={!!showBatch} onOpenChange={(o)=>!o && setShowBatch(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Batch Details — {showBatch?.name}</DialogTitle></DialogHeader>
          {showBatch && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">FEFO automatic — earliest expiry first. Cashier normally not required to choose batches.</p>
              <div className="border rounded divide-y">
                {(products.find(p=>p.id===showBatch.product_id)?.batches ?? []).map((b:any)=>(
                  <div key={b.id} className="p-2 flex justify-between text-sm">
                    <div>
                      <p className="font-mono font-medium">{b.batch_number}</p>
                      <p className="text-xs text-muted-foreground">Exp: {new Date(b.expiry_date).toLocaleDateString()} · {daysUntil(b.expiry_date)<0 ? 'EXPIRED' : `in ${daysUntil(b.expiry_date)}d`}</p>
                    </div>
                    <div className="text-right">
                      <p>Qty {b.quantity_available}</p>
                      <p className="text-xs">{formatUGX(Number(b.selling_price))}</p>
                    </div>
                  </div>
                ))}
                {(products.find(p=>p.id===showBatch.product_id)?.batches?.length ?? 0)===0 && <p className="p-4 text-sm text-muted-foreground text-center">No batch data</p>}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
