"use client";
import * as React from "react";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { cachedFetch, invalidateCache } from "@/lib/offline/cached-fetch";
import { queueProductCreate, queueProductUpdate, queueProductDelete, removeCachedProduct } from "@/lib/offline/sync";
import { usePendingProducts, usePendingDeletedProductIds, isPendingRow } from "@/lib/offline/pending-overlay";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Plus, Search, Eye, Edit, Trash2, Upload, Download, Barcode, Package, AlertTriangle, Clock, Shield, FileText, TrendingUp, Layers, ShoppingCart, Truck, History, Users, Filter, X, ChevronLeft, ChevronRight } from "lucide-react";
import { productTypes, dosageForms, strengthUnits, routes, classifications, sellingUnits } from "@/lib/validations/products";
import { readUserContext } from "@/lib/offline/user-context";
import { useSessionContext } from "@/hooks/session-context";
import { rankProducts, matchesProduct, type PosSearchable } from "@/lib/pos-search";
import { daysUntilExpiry, formatExpiryDate, EXPIRY_CORRECTION_PERMISSION } from "@/lib/batch-expiry";
import { BatchExpiryCorrectionDialog, type ExpiryBatch } from "@/components/products/batch-expiry-correction-dialog";

function localDateStr(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const twoYearsFromNow = (() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 2);
  return localDateStr(d);
})();
function signalProductDataChanged(id?: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem("mediflow:product-data-changed", JSON.stringify({ id, at: Date.now() }));
  } catch {}
}

// Types
type ProductRow = {
  id:string; name:string; generic_name?:string|null; brand_name?:string|null; sku:string; barcode:string|null;
  category_id?:string|null; product_type?:string; dosage_form?:string|null; strength?:string|null; strength_unit?:string|null;
  manufacturer?:string|null; registration_number?:string|null; classification?:string|null;
  reorder_level:number; min_stock?:number|null; max_stock?:number|null;
  track_batch?:boolean; track_expiry?:boolean; fefo_enabled?:boolean;
  default_purchase_cost?:number|null; default_selling_price?:number|null;
  is_active:boolean; created_at:string;
  categories?:{name:string}|null; totalStock?:number; batches?:any[];
};

function StockBadge({stock, reorder, expiring}:{stock:number; reorder:number; expiring:number}){
  if(stock===0) return <Badge variant="destructive">Out of Stock</Badge>;
  if(stock<=reorder) return <Badge variant="warning">Low Stock</Badge>;
  if(expiring>0) return <Badge variant="warning">Expiring Soon</Badge>;
  return <Badge variant="success">In Stock</Badge>;
}
function ExpiryRisk({qty}:{qty:number}){
  if(qty===0) return <span className="text-muted-foreground text-xs">—</span>;
  return <Badge variant="warning">{qty} expiring</Badge>;
}
function BatchExpiryBadge({expiryDate}:{expiryDate:string}){
  const days=daysUntilExpiry(expiryDate);
  const expired=days!==null && days<=0;
  const soon=!expired && days!==null && days<=30;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {formatExpiryDate(expiryDate)}
      {expired ? <Badge variant="destructive">Expired</Badge> : soon ? <Badge variant="warning">Soon</Badge> : null}
    </span>
  );
}

export default function ProductsPage(){
  const { isOnline } = useOnlineStatus();
  const { me } = useSessionContext();
  const pendingProducts = usePendingProducts();
const pendingDeletedIds = usePendingDeletedProductIds();
  const [allProducts,setAllProducts]=React.useState<ProductRow[]>([]);
  const [loading,setLoading]=React.useState(true);
  const [searchQuery,setSearchQuery]=React.useState("");
  const [debouncedSearch,setDebouncedSearch]=React.useState("");
  const [categoryFilter,setCategoryFilter]=React.useState("all");
  const [typeFilter,setTypeFilter]=React.useState("all");
  const [statusFilter,setStatusFilter]=React.useState("all");
  const [supplierFilter,setSupplierFilter]=React.useState("all");
  const [lowStockOnly,setLowStockOnly]=React.useState(false);
  const [expiringOnly,setExpiringOnly]=React.useState(false);
  const [page,setPage]=React.useState(1);
  const perPage=20;
  const [categories,setCategories]=React.useState<any[]>([]);
  const [units,setUnits]=React.useState<any[]>([]);
  const [suppliers,setSuppliers]=React.useState<any[]>([]);
  const [showAdd,setShowAdd]=React.useState(false);
  const [addStep,setAddStep]=React.useState(1);
  const [saving,setSaving]=React.useState(false);
  const [detailId,setDetailId]=React.useState<string|null>(null);
  const [detail,setDetail]=React.useState<any>(null);
  const [showDetail,setShowDetail]=React.useState(false);
const [showImport,setShowImport]=React.useState(false);
const [importRows,setImportRows]=React.useState<any[]>([]);
const [importErrors,setImportErrors]=React.useState<any[]>([]);
const [importing,setImporting]=React.useState(false);
const [importProgress,setImportProgress]=React.useState<{done:number,total:number}|null>(null);
  const [canViewCost,setCanViewCost]=React.useState(true);
  const [canCorrectExpiry,setCanCorrectExpiry]=React.useState(false);
  const [canEditBatchNumber,setCanEditBatchNumber]=React.useState(false);
  const [correctingBatch,setCorrectingBatch]=React.useState<ExpiryBatch|null>(null);
  const [editingId,setEditingId]=React.useState<string|null>(null);

  const [form,setForm]=React.useState({
    name:"", generic_name:"", brand_name:"", sku:"", barcode:"", product_type:"Human Medicine", category_id:"", unit_id:"", description:"", alternative_names:"",
    strength:"", strength_unit:"", dosage_form:"", route:"", pack_size:"", units_per_pack:"", manufacturer:"", country_of_origin:"", registration_number:"", classification:"OTC",
    reorder_level:10, min_stock:0, max_stock:"", reorder_quantity:"", storage_location:"", shelf:"", rack:"", bin:"",
    track_batch:true, track_expiry:true, fefo_enabled:true, allow_negative_stock:false,
    default_purchase_cost:"", default_selling_price:"", min_selling_price:"", tax_category:"standard", tax_inclusive:false,
    preferred_supplier_id:"", supplier_product_code:"",
    opening_enabled:true, opening_quantity:"", opening_batch_number:"", opening_expiry_date:twoYearsFromNow,
    stock_quantity:"", original_stock_quantity:""
  });
  const therapeuticCategories = [
    "Analgesics / Pain Relief","Antipyretics","Anti-inflammatory","Anti-infective / Antimicrobial","Antimalarial","Antiallergic / Antihistamine","Respiratory","Gastrointestinal","Cardiovascular","Endocrine / Metabolic","Dermatological","Ophthalmic","Otic","Oral / Dental","Genitourinary","Reproductive / Maternal Health","Vitamins & Minerals","Electrolytes / Rehydration","Neurological","Musculoskeletal","Blood / Hematological","Immunological","Other / Unclassified"
  ];
  const categoryOptions = React.useMemo(()=>{
    const dbNames = new Set(categories.map((c:any)=>c.name));
    const merged = [...categories];
    for(const t of therapeuticCategories){
      if(!dbNames.has(t)) merged.push({ id: t, name: t, __fallback: true });
    }
    return merged;
  },[categories]);

  // Selling Unit options — curated vocabulary (docs/sellingunit.md) in the
  // recommended order, then custom org units so existing products stay editable.
  // When online the DB provides real units.id UUIDs; when offline the curated
  // names are used as option values (reversed to a real FK on submit).
  const sellingUnitNameById = React.useMemo(()=>{
    const m:Record<string,string>={};
    for(const u of units) m[(u.name||"").trim().toLowerCase()]=u.id;
    return m;
  },[units]);
  const isUuid = (v:string)=>/^[0-9a-f]{8}-/i.test(v);
  const sellingUnitName = (id:string)=>{
    if(!id) return "";
    if(isUuid(id)) return units.find(u=>u.id===id)?.name || "";
    return id; // curated name used as value (offline fallback)
  };
  const unitsOfflineOnly = units.length===0;
  const otherUnits = React.useMemo(()=>units.filter(u=>!sellingUnits.some(s=>s.name.trim().toLowerCase()===(u.name||"").trim().toLowerCase())),[units]);
  // When editing offline, keep the currently picked unit in the
  // dropdown even if its row isn't loaded (so the field never shows blank / never silently
  // changes the saved value).
  const currentUnitKept = React.useMemo(()=>{
    if(!form.unit_id) return null;
    const inList = sellingUnits.some(s=>{
      const realId = sellingUnitNameById[s.name.trim().toLowerCase()];
      return (realId || s.name) === form.unit_id;
    }) || otherUnits.some(u=>u.id===form.unit_id);
    return inList ? null : { id: form.unit_id, name: sellingUnitName(form.unit_id) || "Current unit" };
  },[form.unit_id, sellingUnitNameById, otherUnits]);
  // Client-side search + filter: rankProducts gives relevance ranking (same as POS),
  // works offline against the cached full catalog.
  const allProductsFiltered = React.useMemo(()=>{
    let list = allProducts.filter(p=> !pendingDeletedIds.has(p.id));
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(categoryFilter);
    if(categoryFilter!=="all" && isUuid) list = list.filter(p=> (p as any).category_id === categoryFilter);
    if(categoryFilter!=="all" && !isUuid) list = list.filter((p:any)=> (p.categories?.name || "").toLowerCase() === categoryFilter.toLowerCase());
    if(typeFilter!=="all") list = list.filter(p=> (p as any).product_type === typeFilter);
    if(statusFilter!=="all") list = list.filter(p=> statusFilter==="active" ? p.is_active : !p.is_active);
    if(supplierFilter!=="all") list = list.filter(p=> (p as any).preferred_supplier_id === supplierFilter);
    if(lowStockOnly) list = list.filter(p=> (p.totalStock ?? 0) <= (p.reorder_level ?? 10));
    if(expiringOnly) list = list.filter(p=> (p as any).expiringQty > 0);
    const q = debouncedSearch.trim();
    if(q) list = rankProducts(list, q);
    return list;
  },[allProducts, pendingDeletedIds, debouncedSearch, categoryFilter, typeFilter, statusFilter, supplierFilter, lowStockOnly, expiringOnly]);

  // When online and local search yields no results, fall back to server search
  // (catches products added after the catalog snapshot or not yet cached).
  const [remoteResults,setRemoteResults]=React.useState<ProductRow[]>([]);
  const [remoteSearching,setRemoteSearching]=React.useState(false);
  React.useEffect(()=>{
    const q = debouncedSearch.trim();
    if(!q || allProductsFiltered.length > 0 || !isOnline){ setRemoteResults([]); return; }
    const t=setTimeout(async()=>{
      setRemoteSearching(true);
      try{
        const params=new URLSearchParams({ search: q, pos: "1" });
        const r:any = await cachedFetch(`/api/products?${params.toString()}`);
        const rows:any[] = Array.isArray(r) ? r : r.data ?? [];
        const fresh = rows.filter((xx:any)=>xx.is_active!==false && !allProducts.some(p=>p.id===xx.id));
        setRemoteResults(rankProducts(fresh as ProductRow[], q, 12));
      }catch{ setRemoteResults([]); }
      finally{ setRemoteSearching(false); }
    },250);
    return ()=>clearTimeout(t);
  },[debouncedSearch, allProductsFiltered, allProducts, isOnline]);

  // Merge: client-filtered first, then remote fallback
  const displayProducts = allProductsFiltered.length > 0 ? allProductsFiltered : remoteResults;

  const mergedProducts = React.useMemo(()=>{
    const pend = pendingProducts.filter(pp=>!displayProducts.some(p=>p.id===pp.id));
    return [...pend, ...displayProducts];
  },[pendingProducts, displayProducts]);

  // Client-side pagination (the catalog is now filtered/fetched locally, so the
  // previously server-side page/perPage slicing happens in the browser).
  const pageRows = React.useMemo(
    ()=> mergedProducts.slice((page-1)*perPage, page*perPage),
    [mergedProducts, page, perPage]
  );

  // Permissions check from the shared session payload
  React.useEffect(()=>{
    const roles = Array.isArray(me?.roles) ? me.roles : [];
    setCanViewCost(roles.some((role) => ["Owner","Administrator","Manager"].includes(String(role))));
    const perms = Array.isArray(me?.permissions) ? me.permissions : [];
    setCanCorrectExpiry(perms.includes(EXPIRY_CORRECTION_PERMISSION));
    setCanEditBatchNumber(perms.includes("inventory.adjust") || perms.includes("products.edit"));
  },[me]);

  // Load reference data
  React.useEffect(()=>{
    (async()=>{
      try{
        const {createBrowserClient}=await import("@/lib/supabase/client");
        const sb=createBrowserClient();
        const [{data:cats},{data:sups}]=await Promise.all([
          sb.from("categories").select("id, name").eq("is_active",true).order("name"),
          sb.from("suppliers").select("id, name").eq("is_active",true).order("name").limit(50),
        ]);
        if(cats) setCategories(cats);
        if(sups) setSuppliers(sups);
        // Provision the curated Selling Unit vocabulary (docs/sellingunit.md) for
        // this org so the dropdown resolves to real units.id values (FK intact,
        // works offline after first load). Idempotent — inserts missing names only.
        let uns:any[]=[];
        const {data:existing}=await sb.from("units").select("id, name, abbreviation").order("name");
        if(existing) uns=existing;
        const have=new Set(uns.map((u:any)=>u.name.trim().toLowerCase()));
        const missing=sellingUnits.filter(s=>!have.has(s.name.trim().toLowerCase()));
        if(missing.length>0){
          let orgId=readUserContext()?.organization_id || null;
          if(!orgId){
            const { data:user }=await sb.auth.getUser();
            const { data:pid }=await (sb.from("profiles") as any).select("organization_id").eq("auth_user_id", user?.user?.id).maybeSingle();
            orgId=pid?.organization_id ?? null;
          }
          if(orgId){
            const {data:created,error}=await (sb.from("units") as any).insert(missing.map(s=>({ organization_id: orgId, name: s.name, abbreviation: s.abbreviation }))).select("id, name, abbreviation");
            if(!error && created){ uns=[...uns, ...created]; }
          }
        }
        setUnits(uns);
      }catch{}
    })();
  },[]);

  // debounce search
  React.useEffect(()=>{
    const id=setTimeout(()=>setDebouncedSearch(searchQuery), 300);
    return ()=>clearTimeout(id);
  },[searchQuery]);
  React.useEffect(()=>{ setPage(1); },[debouncedSearch, categoryFilter, typeFilter, statusFilter, supplierFilter, lowStockOnly, expiringOnly]);

  // fetch full product catalog once (cached by cachedFetch for offline)
  // search + filters applied client-side so the search works offline
  const fetchProducts=React.useCallback(async ()=>{
    setLoading(true);
    try{
      const [prodRes, invRes]=await Promise.all([
        cachedFetch(`/api/products`),
        cachedFetch(`/api/inventory`).catch(()=>({stock:[]})),
      ]);
      let list:any[]=[];
      if(Array.isArray(prodRes)) { list=prodRes; }
      else if((prodRes as any).data){ list=(prodRes as any).data; }
      else if((prodRes as any).error) throw new Error((prodRes as any).error);

      // stock enrichment (single source of truth: product_batches)
      const stockRows:any[] = (invRes as any)?.stock ?? [];
      const map:Record<string,{total:number, expiring:number, batches:any[]}> = {};
      const now=new Date();
      for(const b of stockRows){
        const pid=b.product_id;
        if(!map[pid]) map[pid]={total:0, expiring:0, batches:[]};
        map[pid].total+=Number(b.quantity_available);
        map[pid].batches.push(b);
        if(b.expiry_date){
          const days=Math.ceil((new Date(b.expiry_date).getTime()-now.getTime())/86400000);
          if(days>=0 && days<=30) map[pid].expiring+=Number(b.quantity_available);
        }
      }
      setAllProducts(list.map((p:any)=>({
        ...p,
        totalStock: map[p.id]?.total ?? 0,
        expiringQty: map[p.id]?.expiring ?? 0,
        batches: map[p.id]?.batches ?? [],
      })));
    }catch(e){ setAllProducts([]); } finally{ setLoading(false); }
  },[]);

  React.useEffect(()=>{ fetchProducts(); },[fetchProducts]);

  // After a global offline-sync flush (DashboardShell dispatches "mediflow:synced"),
  // refetch so an offline-queued create/update appears without a manual refresh.
  React.useEffect(()=>{
    const onSync=()=>{
      invalidateCache("/api/products");
      invalidateCache("/api/inventory");
      fetchProducts();
    };
    window.addEventListener("mediflow:synced", onSync);
    return ()=>window.removeEventListener("mediflow:synced", onSync);
  },[fetchProducts]);

  // remoteResults is defined above (in the display pipeline)
  const totalCountClient = mergedProducts.length;
  const totalPages=Math.max(1, Math.ceil(totalCountClient/perPage));

  async function submitAdd(){
    if(!form.name.trim()) return alert("Product name is required");
    setSaving(true);
    try{
      // Resolve therapeutic fallback category (product.md Section 7) to a real DB id.
      // The insert MUST carry this org's id: categories.organization_id is NOT NULL and
      // RLS scopes by it, otherwise the row is dropped silently and the product is
      // saved without a category (blank dash in the list).
      let resolvedCategoryId = form.category_id;
      if(resolvedCategoryId && therapeuticCategories.includes(resolvedCategoryId) && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resolvedCategoryId)){
        try{
          const {createBrowserClient}=await import("@/lib/supabase/client");
          const sb=createBrowserClient();
          const {data: existing}=await (sb.from("categories") as any).select("id").eq("name", resolvedCategoryId).maybeSingle();
          if(existing) resolvedCategoryId = existing.id;
          else {
            let orgId=readUserContext()?.organization_id || null;
            if(!orgId){
              const { data:user }=await sb.auth.getUser();
              const { data:pid }=await (sb.from("profiles") as any).select("organization_id").eq("auth_user_id", user?.user?.id).maybeSingle();
              orgId=pid?.organization_id ?? null;
            }
            if(orgId){
              const {data: newCat, error}=await (sb.from("categories") as any).insert({ organization_id: orgId, name: resolvedCategoryId, description: `Therapeutic: ${resolvedCategoryId}` }).select().single();
              if(!error && newCat){ resolvedCategoryId = newCat.id; setCategories(prev=>[...prev, newCat]); }
              else resolvedCategoryId = isOnline ? "" : resolvedCategoryId;
            } else resolvedCategoryId = isOnline ? "" : resolvedCategoryId;
          }
        }catch{ if (isOnline) resolvedCategoryId = ""; }
      }
      // Resolve offline selling-unit name to a real units.id FK when the curated
      // name is not yet in the DB (same resolution pattern as the category fallback).
      let resolvedUnitId = form.unit_id;
      if(resolvedUnitId && !isUuid(resolvedUnitId)){
        const matching = units.find(u=>u.name.trim().toLowerCase()===resolvedUnitId.trim().toLowerCase());
        if(matching) resolvedUnitId = matching.id;
        else {
          const unitEntry = sellingUnits.find(s=>s.name.trim().toLowerCase()===resolvedUnitId.trim().toLowerCase());
          try{
            const {createBrowserClient}=await import("@/lib/supabase/client");
            const sb=createBrowserClient();
            let orgId=readUserContext()?.organization_id || null;
            if(!orgId){
              const { data:user }=await sb.auth.getUser();
              const { data:pid }=await (sb.from("profiles") as any).select("organization_id").eq("auth_user_id", user?.user?.id).maybeSingle();
              orgId=pid?.organization_id ?? null;
            }
            if(orgId){
              const {data:newUnit, error}=await (sb.from("units") as any).insert({ organization_id: orgId, name: resolvedUnitId, abbreviation: unitEntry?.abbreviation||"" }).select("id, name, abbreviation").single();
              if(!error && newUnit){ resolvedUnitId = newUnit.id; setUnits(prev=>[...prev, newUnit]); }
              else resolvedUnitId = isOnline ? "" : resolvedUnitId;
            } else resolvedUnitId = isOnline ? "" : resolvedUnitId;
          }catch{ if (isOnline) resolvedUnitId = ""; }
        }
      }
      const payload:any={
        name:form.name.trim(), generic_name:form.generic_name.trim(), brand_name:form.brand_name.trim(),
        sku:form.sku.trim(), barcode:form.barcode.trim(), product_type:form.product_type, category_id:resolvedCategoryId || "", unit_id:resolvedUnitId || "", description:form.description.trim(), alternative_names: (form as any).alternative_names?.trim() || "",
        strength:form.strength.trim(), strength_unit:form.strength_unit || "", dosage_form:form.dosage_form || "", route:form.route || "",
        pack_size: form.pack_size ? Number(form.pack_size): undefined, units_per_pack: form.units_per_pack ? Number(form.units_per_pack): undefined,
        manufacturer:form.manufacturer.trim(), country_of_origin:form.country_of_origin.trim(), registration_number:form.registration_number.trim(), classification:form.classification,
        reorder_level:Number(form.reorder_level)||0, min_stock:Number(form.min_stock)||0, max_stock: form.max_stock ? Number(form.max_stock): null, reorder_quantity: form.reorder_quantity ? Number(form.reorder_quantity): null,
        storage_location:form.storage_location.trim(), shelf:form.shelf.trim(), rack:form.rack.trim(), bin:form.bin.trim(),
        track_batch: form.track_batch, track_expiry: form.track_expiry, fefo_enabled: form.fefo_enabled, allow_negative_stock: form.allow_negative_stock,
        default_purchase_cost: form.default_purchase_cost ? Number(form.default_purchase_cost): null, default_selling_price: form.default_selling_price ? Number(form.default_selling_price): null, min_selling_price: form.min_selling_price ? Number(form.min_selling_price): null,
        tax_category: form.tax_category, tax_inclusive: form.tax_inclusive, preferred_supplier_id: form.preferred_supplier_id || "",
      };
      if(!editingId && form.opening_enabled && Number(form.opening_quantity)>0){
        payload.initial_stock = { quantity: Number(form.opening_quantity), batch_number: form.opening_batch_number.trim(), expiry_date: form.opening_expiry_date || undefined };
      }
      if(editingId && String(form.stock_quantity).trim() !== ""){
        const sq = Number(form.stock_quantity);
        if(!Number.isFinite(sq) || sq < 0 || Math.floor(sq) !== sq) throw new Error("Stock quantity must be a whole number of 0 or more");
        payload.stock_quantity = sq;
      }
      if (!isOnline) {
        if (editingId) {
          await queueProductUpdate(editingId, payload);
        } else {
          await queueProductCreate(payload);
        }
        setShowAdd(false); setAddStep(1); setEditingId(null);
        setForm({ name:"", generic_name:"", brand_name:"", sku:"", barcode:"", product_type:"Human Medicine", category_id:"", unit_id:"", description:"", alternative_names:"", strength:"", strength_unit:"", dosage_form:"", route:"", pack_size:"", units_per_pack:"", manufacturer:"", country_of_origin:"", registration_number:"", classification:"OTC", reorder_level:10, min_stock:0, max_stock:"", reorder_quantity:"", storage_location:"", shelf:"", rack:"", bin:"", track_batch:true, track_expiry:true, fefo_enabled:true, allow_negative_stock:false, default_purchase_cost:"", default_selling_price:"", min_selling_price:"", tax_category:"standard", tax_inclusive:false, preferred_supplier_id:"", supplier_product_code:"", opening_enabled:true, opening_quantity:"", opening_batch_number:"", opening_expiry_date:twoYearsFromNow, stock_quantity:"", original_stock_quantity:"" });
        alert(editingId ? "Product update queued offline — will sync when you reconnect." : "Product queued offline — will be created when you reconnect.");
        return;
      }
      const method = editingId ? "PATCH" : "POST";
      const body = editingId ? { id: editingId, ...payload } : payload;
      const res=await fetch("/api/products", { method, headers:{"Content-Type":"application/json"}, body: JSON.stringify(body)});
      const j=await res.json();
      if(!res.ok) throw new Error(j.error || "Failed");
      setShowAdd(false); setAddStep(1); setEditingId(null);
      setForm({ name:"", generic_name:"", brand_name:"", sku:"", barcode:"", product_type:"Human Medicine", category_id:"", unit_id:"", description:"", alternative_names:"", strength:"", strength_unit:"", dosage_form:"", route:"", pack_size:"", units_per_pack:"", manufacturer:"", country_of_origin:"", registration_number:"", classification:"OTC", reorder_level:10, min_stock:0, max_stock:"", reorder_quantity:"", storage_location:"", shelf:"", rack:"", bin:"", track_batch:true, track_expiry:true, fefo_enabled:true, allow_negative_stock:false, default_purchase_cost:"", default_selling_price:"", min_selling_price:"", tax_category:"standard", tax_inclusive:false, preferred_supplier_id:"", supplier_product_code:"", opening_enabled:true, opening_quantity:"", opening_batch_number:"", opening_expiry_date:twoYearsFromNow, stock_quantity:"", original_stock_quantity:"" });
      invalidateCache("/api/products");
      invalidateCache("/api/inventory");
      signalProductDataChanged(editingId ?? undefined);
      fetchProducts();
      if(editingId) alert("Product updated");
    }catch(e:any){ alert(e.message); } finally{ setSaving(false); }
  }

  async function openDetail(id:string){
    setDetailId(id); setShowDetail(true);
    try{
      const res:any=await cachedFetch(`/api/products?id=${id}`, undefined, isOnline ? { forceNetwork: true, staleWhileRevalidateMs: 0 } : { staleWhileRevalidateMs: 0 });
      setDetail(res && res.product ? res : null);
    }catch{ setDetail(null); }
  }
  async function afterExpiryCorrection(){
    const productId=detail?.product?.id;
    setCorrectingBatch(null);
    await Promise.all([
      invalidateCache(productId ? `/api/products?id=${productId}` : "/api/products"),
      invalidateCache("/api/products"),
      invalidateCache("/api/inventory"),
      invalidateCache("/api/dashboard"),
      invalidateCache("/api/reports"),
    ]);
    fetchProducts();
    if(productId){
      try{
        const res:any=await cachedFetch(`/api/products?id=${productId}`, undefined, isOnline ? { forceNetwork: true, staleWhileRevalidateMs: 0 } : { staleWhileRevalidateMs: 0 });
        if(res && res.product) setDetail(res);
      }catch{}
    }
  }
  async function handleDelete(id:string, name:string){
    if(!confirm(`Permanently delete "${name}"? This removes the product, all batches and stock from the database, records an inventory deduction, and detaches historical transaction lines while preserving their totals and names. This cannot be undone.`)) return;
    if (!isOnline) {
      await queueProductDelete(id);
      alert("Deletion queued offline — will sync when you reconnect.");
      return;
    }
    const res=await fetch("/api/products", {method:"PATCH", headers:{"Content-Type":"application/json"}, body: JSON.stringify({id, action:"delete"})});
    const j=await res.json();
    if(!res.ok) return alert(j.error);
    await Promise.all([
      invalidateCache("/api/products"),
      invalidateCache("/api/inventory"),
      invalidateCache("/api/reports"),
      invalidateCache("/api/dashboard"),
      invalidateCache("/api/stock-movements"),
    ]);
    try { await removeCachedProduct(id); } catch {}
    fetchProducts();
  }

  async function handleEdit(p:ProductRow){
    setEditingId(p.id);
    setForm({
      name:p.name, generic_name:p.generic_name||"", brand_name:p.brand_name||"", sku:p.sku||"", barcode:p.barcode||"", product_type:(p as any).product_type||"Human Medicine", category_id:(p as any).category_id||"", unit_id:(p as any).unit_id||"", description:(p as any).description||"", alternative_names:(p as any).alternative_names||"",
      strength:(p as any).strength||"", strength_unit:(p as any).strength_unit||"", dosage_form:(p as any).dosage_form||"", route:(p as any).route||"", pack_size:(p as any).pack_size ? String((p as any).pack_size):"", units_per_pack:(p as any).units_per_pack ? String((p as any).units_per_pack):"", manufacturer:(p as any).manufacturer||"", country_of_origin:(p as any).country_of_origin||"", registration_number:(p as any).registration_number||"", classification:(p as any).classification||"OTC",
      reorder_level:p.reorder_level, min_stock:(p as any).min_stock ?? 0, max_stock:(p as any).max_stock ? String((p as any).max_stock):"", reorder_quantity:(p as any).reorder_quantity ? String((p as any).reorder_quantity):"", storage_location:(p as any).storage_location||"", shelf:(p as any).shelf||"", rack:(p as any).rack||"", bin:(p as any).bin||"",
      track_batch:(p as any).track_batch ?? true, track_expiry:(p as any).track_expiry ?? true, fefo_enabled:(p as any).fefo_enabled ?? true, allow_negative_stock:(p as any).allow_negative_stock ?? false,
      default_purchase_cost:(p as any).default_purchase_cost ? String((p as any).default_purchase_cost):"", default_selling_price:(p as any).default_selling_price ? String((p as any).default_selling_price):"", min_selling_price:(p as any).min_selling_price ? String((p as any).min_selling_price):"", tax_category:(p as any).tax_category||"standard", tax_inclusive:(p as any).tax_inclusive||false,
      preferred_supplier_id:(p as any).preferred_supplier_id||"", supplier_product_code:"",
      opening_enabled:false, opening_quantity:"", opening_batch_number:"", opening_expiry_date:twoYearsFromNow,
      stock_quantity: p.totalStock != null ? String(p.totalStock) : "", original_stock_quantity: p.totalStock != null ? String(p.totalStock) : ""
    });
    setAddStep(1); setShowAdd(true);
    try{
      const res:any=await cachedFetch(`/api/products?id=${p.id}`, undefined, isOnline ? { forceNetwork: true, staleWhileRevalidateMs: 0 } : { staleWhileRevalidateMs: 0 });
      if(res && res.product) setDetail(res);
    }catch{}
  }

  function downloadTemplate(){
    const header="Product Name,Selling Unit,Quantity,Selling Price,Purchase Cost,SKU,Barcode,Category";
    const example="Paracetamol 500mg,Tablet,100,5000,3000,PAR-500,1234567890123,Pain Relief";
    const notes=[
      "# Minimal import (only Product Name is required).",
      "# Recommended: Selling Unit, Quantity, Selling Price. Other columns are optional.",
      "# You can edit imported products later one by one.",
      "# Quantity creates opening stock on the first active branch (0/blank = no opening stock).",
      "# Selling Unit can be any unit name (e.g. Tablet, Bottle, Box, Piece).",
      "# SKU/Barcode must be unique if provided. Category must match an existing category name if provided.",
    ].join("\n");
    const blob=new Blob([notes+"\n"+header+"\n"+example+"\n"], {type:"text/csv"});
    const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download="mediflow_product_template.csv"; a.click(); URL.revokeObjectURL(url);
  }
  async function handleImportFile(e:React.ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0]; if(!file) return;
    try {
      const text=await file.text();
      const lines=text.split(/\r?\n/).filter(l=>l.trim() && !l.trim().startsWith("#"));
      if(lines.length===0){ setImportRows([]); setImportErrors([{row:0,error:"File is empty"}]); return; }
    const parseCsvLine=(line:string)=>{
      const out:string[]=[]; let cur=""; let inQ=false;
      for(let i=0;i<line.length;i++){
        const ch=line[i];
        if(ch==='"'){ if(inQ && line[i+1]==='"'){ cur+='"'; i++; } else inQ=!inQ; }
        else if(ch==="," && !inQ){ out.push(cur); cur=""; }
        else cur+=ch;
      }
      out.push(cur);
      return out.map(s=>s.trim());
    };
    const header=parseCsvLine(lines[0]).map(h=>h.trim().toLowerCase());
    const rows=lines.slice(1).map(line=>{
      const cols=parseCsvLine(line); const obj:any={};
      header.forEach((h,i)=> obj[h]= (cols[i]||"").trim());
      return {
        name: obj["product name"]||obj["name"]||"",
        generic_name: obj["generic name"]||"",
        brand_name: obj["brand"]||"",
        sku: obj["sku"]||"",
        barcode: obj["barcode"]||"",
        product_type: obj["product type"]||"",
        category: obj["category"]||"",
        dosage_form: obj["dosage form"]||"",
        strength: obj["strength"]||"",
        strength_unit: obj["strength unit"]||"",
        pack_size: obj["pack size"]||"",
        manufacturer: obj["manufacturer"]||"",
        reorder_level: obj["reorder level"]||"",
        min_stock: obj["min stock"]||"",
        max_stock: obj["max stock"]||"",
        selling_price: obj["selling price"]||obj["price"]||"",
        purchase_cost: obj["purchase cost"]||obj["cost"]||"",
        tax_category: obj["tax category"]||"",
        selling_unit: obj["selling unit"]||obj["unit"]||obj["unit of measure"]||obj["uom"]||"",
        quantity: obj["quantity"]||obj["qty"]||obj["opening stock"]||obj["stock"]||""
      };
    });

    const errs:any[]=[];
    const seenSku=new Set(); const seenBarcode=new Set();
    const numOk=(v:string)=> v==="" || /^-?\d+(\.\d+)?$/.test(String(v).replace(/,/g,""));
    const existingNames = new Set((allProducts||[]).map((p:any)=>String(p.name||"").trim().toLowerCase()).filter(Boolean));
    const existingSkus = new Set((allProducts||[]).map((p:any)=>String(p.sku||"").trim().toLowerCase()).filter(Boolean));
    const existingBarcodes = new Set((allProducts||[]).map((p:any)=>String((p as any).barcode||"").trim().toLowerCase()).filter(Boolean));
    const dupes:any[]=[];

    rows.forEach((r:any,i:number)=>{
      const row=i+2;
      if(!String(r.name||"").trim()) errs.push({row, error:"Missing Product Name (required)"});
      if(r.sku && seenSku.has(r.sku.toLowerCase())) errs.push({row, error:`Duplicate SKU in file: ${r.sku}`});
      if(r.barcode && seenBarcode.has(r.barcode.toLowerCase())) errs.push({row, error:`Duplicate Barcode in file: ${r.barcode}`});
      if(r.sku) seenSku.add(r.sku.toLowerCase());
      if(r.barcode) seenBarcode.add(r.barcode.toLowerCase());
      if(r.sku && existingSkus.has(String(r.sku).toLowerCase())) errs.push({row, error:`SKU already exists in system: ${r.sku}`});
      if(r.barcode && existingBarcodes.has(String(r.barcode).toLowerCase())) errs.push({row, error:`Barcode already exists in system: ${r.barcode}`});
      if(!numOk(r.selling_price)) errs.push({row, error:"Selling Price must be a number"});
      if(!numOk(r.purchase_cost)) errs.push({row, error:"Purchase Cost must be a number"});
      if(!numOk(r.quantity)) errs.push({row, error:"Quantity must be a number"});
      if(!numOk(r.reorder_level)) errs.push({row, error:"Reorder Level must be a number"});
      if(!numOk(r.min_stock)) errs.push({row, error:"Min Stock must be a number"});
      if(!numOk(r.max_stock)) errs.push({row, error:"Max Stock must be a number"});
      if(!numOk(r.pack_size)) errs.push({row, error:"Pack Size must be a number"});
      const nameKey=String(r.name||"").trim().toLowerCase();
      if(nameKey && existingNames.has(nameKey)){
        dupes.push({ row, name: r.name, sku: r.sku, barcode: r.barcode, selling_unit: r.selling_unit, quantity: r.quantity });
      }
    });

    rows.forEach((r:any,i:number)=>{ r._row = i+2; });
    const errsByOldRow = new Map<number, string[]>();
    for(const e of errs){ const arr=errsByOldRow.get(e.row)||[]; arr.push(e.error); errsByOldRow.set(e.row,arr); }

    let finalRows:any[] = rows;
    if(dupes.length>0){
      const list = dupes.slice(0,8).map((d:any)=>`Row ${d.row}: ${d.name}`).join("\n");
      const msg = `Found ${dupes.length} product(s) that already exist by name.\n\n${list}${dupes.length>8 ? "\n...and more" : ""}\n\nPress OK to SKIP these existing products and import the rest.\nPress Cancel to keep them in preview (you can rename/remove them before import).`;
      const skip = window.confirm(msg);
      const dupeRows = new Set(dupes.map((d:any)=>d.row));
      if(skip){
        finalRows = rows.filter((r:any)=> !dupeRows.has(r._row));
      } else {
        for(const d of dupes){ const arr=errsByOldRow.get(d.row)||[]; arr.push(`Product already exists: ${d.name} (skip, rename, or remove row)`); errsByOldRow.set(d.row,arr); }
      }
    }
    const finalErrors:any[] = [];
    finalRows = finalRows.map((r:any,i:number)=>{
      const newRow=i+2;
      const oldRow=r._row;
      for(const m of (errsByOldRow.get(oldRow) || [])) finalErrors.push({row:newRow, error:m});
      return {...r, _row:newRow};
    });
    setImportRows(finalRows);
    setImportErrors(finalErrors);
    } catch (err:any) {
      setImportRows([]);
      setImportErrors([{row:0,error: err?.message || "Failed to read CSV file"}]);
    } finally {
      e.target.value = "";
    }
  }
  async function commitImport(){
    if(importing) return;
    const valid = importRows.filter((_,i)=> !importErrors.some(e=>e.row===i+2));
    if(valid.length===0) return alert("No valid rows to import");
    const rowsForImport=valid.map((r:any)=>({
      name:String(r.name||"").trim(),
      sku:String(r.sku||"").trim(),
      barcode:String(r.barcode||"").trim(),
      category: String(r.category||"").trim(),
      generic_name:String(r.generic_name||"").trim(),
      brand_name:String(r.brand_name||"").trim(),
      product_type:String(r.product_type||"").trim(),
      dosage_form:String(r.dosage_form||"").trim(),
      strength:String(r.strength||"").trim(),
      strength_unit:String(r.strength_unit||"").trim(),
      pack_size:r.pack_size,
      manufacturer:String(r.manufacturer||"").trim(),
      reorder_level:r.reorder_level,
      min_stock:r.min_stock,
      max_stock:r.max_stock,
      default_selling_price:r.selling_price,
      default_purchase_cost:r.purchase_cost,
      tax_category:String(r.tax_category||"").trim(),
      selling_unit:String(r.selling_unit||"").trim(),
      quantity:r.quantity,
    }));
    setImporting(true);
    setImportProgress({done:0,total:rowsForImport.length});
    try {
      if (!isOnline) {
        for (const row of rowsForImport) { await queueProductCreate(row as any); }
        alert(`${rowsForImport.length} product(s) queued offline - will be imported when you reconnect.`);
        setShowImport(false); setImportRows([]); setImportErrors([]);
        return;
      }
      const CHUNK_SIZE = 20;
      let succeeded = 0; let failed = 0; let stopped = false;
      const allErrors:any[] = [];
      for(let offset=0; offset<rowsForImport.length; offset+=CHUNK_SIZE){
        const chunk = rowsForImport.slice(offset, offset+CHUNK_SIZE);
        const controller = new AbortController();
        const timer = setTimeout(()=>controller.abort(), 60000);
        try {
          const res = await fetch("/api/products", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({action:"bulk_import", rows: chunk}), signal: controller.signal});
          const j = await res.json().catch(()=>({}));
          if(!res.ok) throw new Error(j.error || `Import failed (server error ${res.status})`);
          succeeded += Number(j.success||0);
          failed += Number(j.failed||0);
          for(const e of (Array.isArray(j.errors)?j.errors:[])) allErrors.push({...e, row: Number(e.row||0)+offset});
          setImportProgress({done: Math.min(offset+chunk.length, rowsForImport.length), total: rowsForImport.length});
        } catch (err:any) {
          failed += chunk.length;
          allErrors.push({row: offset+1, name: chunk[0]?.name||"", error: err?.name==="AbortError" ? "Request timed out" : (err?.message || "Network error while importing products.")});
          stopped = true;
          break;
        } finally { clearTimeout(timer); }
      }
      const errDetail = allErrors.length ? "\n" + allErrors.slice(0,5).map((e:any)=>`Row ${e.row} (${e.name||""}): ${e.error}`).join("\n") + (allErrors.length>5?`\n...and ${allErrors.length-5} more`:"") : "";
      alert(`${stopped ? "Import stopped early. " : ""}${succeeded} succeeded, ${failed} failed${errDetail}${stopped ? "\nCheck the product list before retrying to avoid duplicates." : ""}`);
      if(succeeded>0){ invalidateCache("/api/products"); fetchProducts(); }
      if(!stopped && failed===0){ setShowImport(false); setImportRows([]); setImportErrors([]); }
    } catch (err:any) {
      alert(err?.message || "Network error while importing products.");
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  function generateBarcode(){ const code=""+Math.floor(100000000000 + Math.random()*900000000000); setForm(f=>({...f, barcode: code})); }

  const clearFilters=()=>{ setCategoryFilter("all"); setTypeFilter("all"); setStatusFilter("all"); setSupplierFilter("all"); setLowStockOnly(false); setExpiringOnly(false); setSearchQuery(""); };

  return (
    <div className="space-y-6">
      {!isOnline && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          You are offline. Product changes (add, edit, delete) will be saved locally and synced automatically when you reconnect. You can continue viewing the last-synced catalog.
        </div>
      )}
      <PageHeader icon={Package} title="Products" description="Pharmacy Product Master & Catalog — single source of truth for POS, Inventory, Purchases, Reports">
        <Button variant="outline" onClick={()=>setShowImport(true)}><Upload className="h-4 w-4 mr-2"/>Import</Button>
        <Button variant="outline" onClick={downloadTemplate}><Download className="h-4 w-4 mr-2"/>Template</Button>
        <Button onClick={()=>{ setEditingId(null); setAddStep(1); setShowAdd(true); }}><Plus className="h-4 w-4 mr-2"/>Add Product</Button>
      </PageHeader>

      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-col gap-4 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/>
              <Input placeholder="Search name / generic / brand / SKU / barcode / manufacturer..." value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} className="pl-9" aria-label="Search products"/>
            </div>
            <Button variant="outline" onClick={clearFilters}><X className="h-4 w-4 mr-2"/>Clear</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)} className="w-[200px]">
              <option value="all">All Product Types</option>
              {productTypes.map(t=><option key={t} value={t}>{t}</option>)}
            </Select>
            <Select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)} className="w-[200px]">
              <option value="all">All Categories</option>
              {categoryOptions.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} className="w-[150px]">
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
            <Select value={supplierFilter} onChange={e=>setSupplierFilter(e.target.value)} className="w-[180px]">
              <option value="all">All Suppliers</option>
              {suppliers.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
            <label className="inline-flex items-center gap-2 text-sm border rounded-md px-3 py-1.5 cursor-pointer"><input type="checkbox" checked={lowStockOnly} onChange={e=>setLowStockOnly(e.target.checked)}/> Low Stock</label>
            <label className="inline-flex items-center gap-2 text-sm border rounded-md px-3 py-1.5 cursor-pointer"><input type="checkbox" checked={expiringOnly} onChange={e=>setExpiringOnly(e.target.checked)}/> Expiring Soon</label>
          </div>
          <div className="flex gap-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1"><Barcode className="h-3 w-3"/> Barcode searchable</span>
            <span className="flex items-center gap-1"><Shield className="h-3 w-3"/> Tax & NDA fields preserved</span>
            <span className="flex items-center gap-1"><Layers className="h-3 w-3"/> FEFO via batches</span>
          </div>
        </CardContent>
      </Card>

      {/* List */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-6 space-y-4">{[...Array(6)].map((_,i)=><div key={i} className="flex gap-4"><Skeleton className="h-12 w-12"/><div className="flex-1 space-y-2"><Skeleton className="h-4 w-48"/><Skeleton className="h-3 w-32"/></div><Skeleton className="h-8 w-20"/></div>)}</div>
          ) : mergedProducts.length===0 && pendingProducts.length===0 ? (
            <EmptyState icon={Package} title="No products found" description="Adjust search/filters or add your first product." action={<Button onClick={()=>setShowAdd(true)}>Add Product</Button>}/>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden lg:block overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead>Generic</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead>Barcode</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Form</TableHead>
                      <TableHead>Strength</TableHead>
                      <TableHead>Selling Unit</TableHead>
                      <TableHead className="text-right">Stock</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Stock Status</TableHead>
                      <TableHead>Expiry Risk</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map(p=>{
                      const pending=isPendingRow(p);
                      return (
                      <TableRow key={p.id} className="hover:bg-muted/40">
                        <TableCell className="font-medium max-w-[200px] truncate" title={p.name}>{p.name}{pending && <Badge variant="warning" className="ml-2">Pending sync</Badge>}<div className="text-xs text-muted-foreground truncate">{(p as any).manufacturer||""}</div></TableCell>
                        <TableCell className="text-muted-foreground">{p.generic_name||"—"}</TableCell>
                        <TableCell className="font-mono text-xs">{p.sku||"—"}</TableCell>
                        <TableCell className="font-mono text-xs">{p.barcode ? <span className="inline-flex items-center gap-1"><Barcode className="h-3 w-3"/>{p.barcode}</span> : "—"}</TableCell>
                        <TableCell>{(p as any).categories?.name || "—"}</TableCell>
                        <TableCell>{(p as any).dosage_form||"—"}</TableCell>
                        <TableCell>{(p as any).strength ? `${(p as any).strength}${(p as any).strength_unit||""}`:"—"}</TableCell>
                        <TableCell>{(p as any).units?.name || sellingUnitName((p as any).unit_id) || "—"}</TableCell>
                        <TableCell className="text-right font-medium">{p.totalStock ?? 0}</TableCell>
                        <TableCell className="text-right">{(p as any).default_selling_price ? `UGX ${Number((p as any).default_selling_price).toLocaleString()}` : "—"}</TableCell>
                        <TableCell><Badge variant={p.is_active ? "success":"secondary"}>{p.is_active ? "Active":"Inactive"}</Badge></TableCell>
                        <TableCell><StockBadge stock={p.totalStock ?? 0} reorder={p.reorder_level} expiring={(p as any).expiringQty ?? 0}/></TableCell>
                        <TableCell><ExpiryRisk qty={(p as any).expiringQty ?? 0}/></TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="icon" disabled={pending} title={pending?"Pending sync": undefined} onClick={()=>openDetail(p.id)} aria-label="View"><Eye className="h-4 w-4"/></Button>
                            <Button variant="ghost" size="icon" disabled={pending} title={pending?"Pending sync": undefined} onClick={()=>handleEdit(p as any)} aria-label="Edit"><Edit className="h-4 w-4"/></Button>
                            <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" disabled={pending} title={pending?"Pending sync":"Delete permanently"} onClick={()=>handleDelete(p.id, p.name)} aria-label="Delete"><Trash2 className="h-4 w-4"/></Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );})}
                  </TableBody>
                </Table>
              </div>
              {/* Mobile cards */}
              <div className="lg:hidden p-4 grid gap-3 sm:grid-cols-2">
                {pageRows.map(p=>{
                  const pending=isPendingRow(p);
                  return (
                  <Card key={p.id} className="overflow-hidden">
                    <CardContent className="p-4 space-y-2">
                      <div className="flex justify-between gap-2"><p className="font-semibold line-clamp-2">{p.name}</p>{pending ? <Badge variant="warning">Pending sync</Badge> : <Badge variant={p.is_active?"success":"secondary"}>{p.is_active?"Active":"Inactive"}</Badge>}</div>
                      {p.generic_name && <p className="text-xs text-muted-foreground">{p.generic_name} • {(p as any).brand_name||""}</p>}
                      <div className="flex flex-wrap gap-1 text-xs"><span className="font-mono">{p.sku||"No SKU"}</span>{p.barcode && <span className="inline-flex items-center gap-1"><Barcode className="h-3 w-3"/>{p.barcode}</span>}</div>
                      {(p as any).units?.name || sellingUnitName((p as any).unit_id) ? <div className="text-xs text-muted-foreground">Selling unit: <strong>{(p as any).units?.name || sellingUnitName((p as any).unit_id)}</strong></div> : null}
                      <div className="flex flex-wrap gap-1"><StockBadge stock={p.totalStock??0} reorder={p.reorder_level} expiring={(p as any).expiringQty??0}/> {(p as any).expiringQty>0 && <ExpiryRisk qty={(p as any).expiringQty}/>}</div>
                      <div className="flex justify-between text-sm"><span>Stock: <strong>{p.totalStock ?? 0}</strong></span><span>{(p as any).default_selling_price ? `UGX ${Number((p as any).default_selling_price).toLocaleString()}`:"—"}</span></div>
                      <div className="flex gap-1"><Button size="sm" variant="outline" className="flex-1" disabled={pending} title={pending?"Pending sync": undefined} onClick={()=>openDetail(p.id)}><Eye className="h-4 w-4 mr-1"/>View</Button><Button size="sm" variant="outline" className="flex-1" disabled={pending} title={pending?"Pending sync": undefined} onClick={()=>handleEdit(p as any)}><Edit className="h-4 w-4 mr-1"/>Edit</Button><Button size="sm" variant="outline" className="flex-1 text-destructive hover:text-destructive" disabled={pending} title={pending?"Pending sync":"Delete permanently"} onClick={()=>handleDelete(p.id, p.name)}><Trash2 className="h-4 w-4 mr-1"/>Delete</Button></div>
                    </CardContent>
                  </Card>
                );})}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Showing {(page-1)*perPage+1}–{Math.min(page*perPage, totalCountClient)} of {totalCountClient}{(pendingProducts.length>0 && ` + ${pendingProducts.length} pending sync`)} • Page {page}/{totalPages}</p>
        <div className="flex gap-2"><Button variant="outline" size="sm" disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}><ChevronLeft className="h-4 w-4"/>Previous</Button><Button variant="outline" size="sm" disabled={page>=totalPages} onClick={()=>setPage(p=>Math.min(totalPages,p+1))}>Next<ChevronRight className="h-4 w-4 ml-1"/></Button></div>
      </div>

      {/* Product Profile Dialog */}
      <Dialog open={showDetail} onOpenChange={setShowDetail}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-card">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Package className="h-5 w-5"/>Product Profile</DialogTitle><DialogDescription>Master data — stock, batches, suppliers, history. Price changes do not rewrite history.</DialogDescription></DialogHeader>
          {!detail ? <div className="p-6"><Skeleton className="h-40 w-full"/></div> : (
            <Tabs value={detailId ? "overview" : "overview"} defaultValue="overview" onValueChange={()=>{}}>
              <TabsList className="w-full justify-start overflow-x-auto">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="batches">Batches</TabsTrigger>
                <TabsTrigger value="stock">Stock</TabsTrigger>
                <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
                <TabsTrigger value="purchases">Purchases</TabsTrigger>
                <TabsTrigger value="sales">Sales</TabsTrigger>
                <TabsTrigger value="movements">Movements</TabsTrigger>
                <TabsTrigger value="price">Price History</TabsTrigger>
                <TabsTrigger value="audit">Audit</TabsTrigger>
              </TabsList>
              {/* Simple tab state handled via manual */}
              <div className="mt-4 space-y-6">
                {/* Overview */}
                <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><FileText className="h-4 w-4"/>Overview</CardTitle></CardHeader><CardContent className="grid gap-3 md:grid-cols-2 text-sm">
                  <div><span className="text-muted-foreground">Name:</span> <strong>{detail.product.name}</strong></div>
                  <div><span className="text-muted-foreground">Generic:</span> {detail.product.generic_name||"—"}</div>
                  <div><span className="text-muted-foreground">Brand:</span> {detail.product.brand_name||"—"}</div>
                  <div><span className="text-muted-foreground">SKU:</span> <span className="font-mono">{detail.product.sku||"—"}</span></div>
                  <div><span className="text-muted-foreground">Barcode:</span> <span className="font-mono flex items-center gap-1">{detail.product.barcode ? <><Barcode className="h-4 w-4"/>{detail.product.barcode}</>: "—"}</span></div>
                  <div><span className="text-muted-foreground">Category:</span> {detail.product.categories?.name||"—"}</div>
                  <div><span className="text-muted-foreground">Type:</span> {detail.product.product_type||"—"}</div>
                  <div><span className="text-muted-foreground">Form:</span> {detail.product.dosage_form||"—"}</div>
                  <div><span className="text-muted-foreground">Strength:</span> {detail.product.strength ? `${detail.product.strength}${detail.product.strength_unit||""}`:"—"}</div>
                  <div><span className="text-muted-foreground">Selling Unit:</span> {detail.product.units?.name || sellingUnitName(detail.product.unit_id) || "—"}</div>
                  <div><span className="text-muted-foreground">Manufacturer:</span> {detail.product.manufacturer||"—"}</div>
                  <div><span className="text-muted-foreground">Country:</span> {detail.product.country_of_origin||"—"}</div>
                  <div><span className="text-muted-foreground">Reg No:</span> {detail.product.registration_number||"—"}</div>
                  <div><span className="text-muted-foreground">Status:</span> <Badge variant={detail.product.is_active?"success":"secondary"}>{detail.product.is_active?"Active":"Inactive"}</Badge></div>
                </CardContent></Card>

                <div className="grid gap-4 md:grid-cols-3">
                  <Card><CardHeader><CardTitle className="text-sm flex items-center gap-2"><Layers className="h-4 w-4"/>Stock</CardTitle></CardHeader><CardContent><p className="text-2xl font-bold">{detail.totalStock}</p><p className="text-xs text-muted-foreground">Total available • By branch: {Object.entries(detail.stockByBranch).map(([k,v])=>`${v}`).join(", ")||"—"}</p>{detail.lowStock && <Badge variant="warning" className="mt-2">Low Stock</Badge>}{detail.expiringQty>0 && <Badge variant="warning" className="mt-2 ml-1">Expiring: {detail.expiringQty}</Badge>}</CardContent></Card>
                  <Card><CardHeader><CardTitle className="text-sm flex items-center gap-2"><TrendingUp className="h-4 w-4"/>Pricing</CardTitle></CardHeader><CardContent><p className="text-sm">Purchase: <strong>{detail.product.default_purchase_cost ? `UGX ${Number(detail.product.default_purchase_cost).toLocaleString()}`:"—"}</strong></p><p className="text-sm">Selling: <strong>{detail.product.default_selling_price ? `UGX ${Number(detail.product.default_selling_price).toLocaleString()}`:"—"}</strong></p>{canViewCost ? <p className="text-xs text-muted-foreground">Margin: {detail.product.default_selling_price && detail.product.default_purchase_cost ? `${Math.round((1-Number(detail.product.default_purchase_cost)/Number(detail.product.default_selling_price))*100)}%`: "—"}</p> : <p className="text-xs text-muted-foreground">Cost hidden by permission</p>}</CardContent></Card>
                  <Card><CardHeader><CardTitle className="text-sm flex items-center gap-2"><Shield className="h-4 w-4"/>Location</CardTitle></CardHeader><CardContent><p className="text-sm">{detail.product.storage_location||"—"}</p><p className="text-xs text-muted-foreground">Shelf {detail.product.shelf||"—"} • Rack {detail.product.rack||"—"} • Bin {detail.product.bin||"—"}</p><p className="text-xs mt-1">Batch:{detail.product.track_batch?" ✔":" ✘"} Expiry:{detail.product.track_expiry?" ✔":" ✘"} FEFO:{detail.product.fefo_enabled?" ✔":" ✘"}</p></CardContent></Card>
                </div>

                <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><Layers className="h-4 w-4"/>Batches (FEFO)</CardTitle><CardDescription>Inventory lot — expiry-aware, FEFO selection used by POS. Expiry corrections are permission-controlled and audited.</CardDescription></CardHeader><CardContent>
                  {detail.batches?.length===0 ? <p className="text-sm text-muted-foreground">No batches — purchase receiving creates batches</p> : <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Batch</TableHead><TableHead>Expiry</TableHead><TableHead>Qty Avail</TableHead><TableHead>Qty Recv</TableHead><TableHead>Purchase</TableHead><TableHead>Selling</TableHead><TableHead>Supplier</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{detail.batches.map((b:any)=><TableRow key={b.id}><TableCell className="font-mono">{b.batch_number}</TableCell><TableCell><BatchExpiryBadge expiryDate={b.expiry_date}/></TableCell><TableCell>{b.quantity_available}</TableCell><TableCell>{b.quantity_received}</TableCell><TableCell>{canViewCost ? `UGX ${Number(b.purchase_price).toLocaleString()}`:"—"}</TableCell><TableCell>UGX {Number(b.selling_price).toLocaleString()}</TableCell><TableCell>{b.suppliers?.name||b.supplier_id?.slice(0,8)||"—"}</TableCell><TableCell className="text-right">{canCorrectExpiry ? <Button variant="outline" size="sm" disabled={!isOnline} title={!isOnline ? "Requires a live connection" : "Correct expiry date"} onClick={()=>setCorrectingBatch(b)}><Edit className="h-3.5 w-3.5 mr-1"/>Correct Expiry</Button> : <span className="text-xs text-muted-foreground">—</span>}</TableCell></TableRow>)}</TableBody></Table></div>}
                </CardContent></Card>

                <div className="grid gap-4 md:grid-cols-2">
                  <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><Users className="h-4 w-4"/>Suppliers</CardTitle></CardHeader><CardContent>{detail.suppliers?.length===0 ? <p className="text-sm text-muted-foreground">Multiple suppliers supported — link preferred & alternate</p> : <div className="space-y-2">{detail.suppliers.map((s:any)=><div key={s.id} className="flex justify-between border rounded p-2 text-sm"><span>{s.suppliers?.name} {s.is_preferred && <Badge variant="success">Preferred</Badge>}</span><span className="text-muted-foreground">{s.supplier_product_code||""}</span></div>)}</div>}</CardContent></Card>
                  <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><History className="h-4 w-4"/>Price History</CardTitle></CardHeader><CardContent>{detail.priceHistory?.length===0 ? <p className="text-sm text-muted-foreground">No price changes — historical sales preserve transaction price</p> : <div className="space-y-1 text-sm">{detail.priceHistory.map((h:any)=><div key={h.id} className="flex justify-between"><span>{h.field_name}</span><span>{h.old_value||"—"} → {h.new_value||h.new_value}</span><span className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleDateString()}</span></div>)}</div>}</CardContent></Card>
                </div>

                <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><TrendingUp className="h-4 w-4"/>Stock Movements</CardTitle></CardHeader><CardContent>{detail.movements?.length===0 ? <p className="text-sm text-muted-foreground">No movements yet</p> : <Table><TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Qty</TableHead><TableHead>Batch</TableHead><TableHead>Date</TableHead></TableRow></TableHeader><TableBody>{detail.movements.map((m:any)=><TableRow key={m.id}><TableCell><Badge variant="outline">{m.movement_type}</Badge></TableCell><TableCell>{m.quantity}</TableCell><TableCell className="font-mono text-xs">{m.product_batches?.batch_number||m.batch_id?.slice(0,8)||"—"}</TableCell><TableCell className="text-xs">{new Date(m.created_at).toLocaleDateString()}</TableCell></TableRow>)}</TableBody></Table>}</CardContent></Card>
                <Card><CardHeader><CardTitle className="text-base flex items-center gap-2"><FileText className="h-4 w-4"/>Audit</CardTitle></CardHeader><CardContent>{detail.audit?.length===0 ? <p className="text-sm text-muted-foreground">No audit — product created/edited/archived are logged</p> : <div className="space-y-2 text-sm">{detail.audit.map((a:any)=><div key={a.id} className="border rounded p-2"><p className="font-medium">{a.action}</p><p className="text-xs text-muted-foreground">{new Date(a.created_at).toLocaleString()}</p></div>)}</div>}</CardContent></Card>

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={()=>openDetail(detail.product.id)}><Clock className="h-4 w-4 mr-2"/>Refresh</Button>
                  <Button variant="outline" onClick={()=>{ setShowDetail(false); handleEdit({ ...detail.product, totalStock: detail.totalStock }); }}><Edit className="h-4 w-4 mr-2"/>Edit</Button>
                  <Button variant="outline" onClick={()=> window.location.href=`/pos` }><ShoppingCart className="h-4 w-4 mr-2"/>Sell in POS</Button>
                  <Button variant="outline" onClick={()=> window.location.href=`/inventory`}><Layers className="h-4 w-4 mr-2"/>Inventory</Button>
                </div>
              </div>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      {/* Add/Edit Product — 6 steps */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-card">
          <DialogHeader><DialogTitle>{editingId ? "Edit Product" : "Add Product"} — Step {addStep}/6</DialogTitle><DialogDescription>Master product — changing config does not rewrite historical sales (transaction price preserved)</DialogDescription></DialogHeader>

          <div className="flex gap-1 mb-2 overflow-x-auto">
            {["Identity","Pharma","Inventory","Pricing","Supplier","Review"].map((s,i)=><Badge key={s} variant={addStep===i+1?"default":"secondary"}>{i+1}. {s}</Badge>)}
          </div>

          {addStep===1 && (
            <div className="space-y-4">
              <div><Label>Product/Brand Name *</Label><Input value={form.name} onChange={e=>setForm({...form, name:e.target.value})} placeholder="Paracetamol 500mg Tablet"/></div>
              <div className="grid md:grid-cols-2 gap-3">
                <div><Label>Generic/INN</Label><Input value={form.generic_name} onChange={e=>setForm({...form, generic_name:e.target.value})} placeholder="Paracetamol"/></div>
                <div><Label>Brand</Label><Input value={form.brand_name} onChange={e=>setForm({...form, brand_name:e.target.value})} placeholder="Panadol"/></div>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div><Label>SKU / Internal Code</Label><Input value={form.sku} onChange={e=>setForm({...form, sku:e.target.value})} placeholder="PAR-500"/></div>
                <div><Label>Barcode / GTIN</Label><div className="flex gap-2"><Input value={form.barcode} onChange={e=>setForm({...form, barcode:e.target.value})} placeholder="Manufacturer GTIN"/><Button type="button" variant="outline" onClick={generateBarcode}><Barcode className="h-4 w-4 mr-1"/>Generate</Button></div><p className="text-xs text-muted-foreground">Unique — preserves manufacturer GTIN if present</p></div>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div><Label>Product Type</Label><Select value={form.product_type} onChange={e=>setForm({...form, product_type:e.target.value})}><option value="">Select</option>{productTypes.map(t=><option key={t} value={t}>{t}</option>)}</Select></div>
                <div><Label>Category (Therapeutic)</Label><Select value={form.category_id} onChange={e=>setForm({...form, category_id:e.target.value})}><option value="">No category</option>{categoryOptions.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
              </div>
              <div><Label>Alternative/Search Names</Label><Input value={form.alternative_names} onChange={e=>setForm({...form, alternative_names:e.target.value})} placeholder="Also known as... (comma separated)"/></div>
              <div><Label>Short Description</Label><Textarea value={form.description} onChange={e=>setForm({...form, description:e.target.value})} placeholder="Product master description"/></div>
            </div>
          )}

          {addStep===2 && (
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-3">
                <div><Label>Strength</Label><Input value={form.strength} onChange={e=>setForm({...form, strength:e.target.value})} placeholder="500"/></div>
                <div><Label>Unit</Label><Select value={form.strength_unit} onChange={e=>setForm({...form, strength_unit:e.target.value})}><option value="">Select</option>{strengthUnits.map(u=><option key={u} value={u}>{u}</option>)}</Select></div>
                <div><Label>Dosage Form</Label><Select value={form.dosage_form} onChange={e=>setForm({...form, dosage_form:e.target.value})}><option value="">Select</option>{dosageForms.map(f=><option key={f} value={f}>{f}</option>)}</Select></div>
              </div>
              <div className="grid md:grid-cols-3 gap-3">
                <div><Label>Route</Label><Select value={form.route} onChange={e=>setForm({...form, route:e.target.value})}><option value="">Select</option>{routes.map(r=><option key={r} value={r}>{r}</option>)}</Select></div>
                <div><Label>Pack Size/No. of Packs Available</Label><Input type="number" min={1} value={form.pack_size} onChange={e=>setForm({...form, pack_size:e.target.value})} placeholder="e.g. 10 packs"/></div>
                <div><Label>Units per Pack</Label><Input type="number" min={1} value={form.units_per_pack} onChange={e=>setForm({...form, units_per_pack:e.target.value})} placeholder="e.g. 24"/></div>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div><Label>Selling Unit</Label>
                  <Select value={form.unit_id} onChange={e=>setForm({...form, unit_id:e.target.value})}>
                    <option value="">Select selling unit</option>
                    {currentUnitKept && <option value={currentUnitKept.id}>{currentUnitKept.name}</option>}
                    {sellingUnits.map(s=>{
                      const realId = sellingUnitNameById[s.name.trim().toLowerCase()];
                      return <option key={realId||s.name} value={realId||s.name}>{s.name}</option>;
                    })}
                    {otherUnits.length>0 && (
                      <optgroup label="Other units">
                        {otherUnits.map(u=><option key={u.id} value={u.id}>{u.name} {u.abbreviation&&`(${u.abbreviation})`}</option>)}
                      </optgroup>
                    )}
                  </Select>
                  {unitsOfflineOnly && <p className="text-xs text-muted-foreground">Offline — your selection will be saved once you reconnect.</p>}
                </div>
                <div><Label>Manufacturer</Label><Input value={form.manufacturer} onChange={e=>setForm({...form, manufacturer:e.target.value})} placeholder="MediPharm Ltd"/></div>
              </div>
              <div className="grid md:grid-cols-3 gap-3">
                <div><Label>Country of Origin</Label><Input value={form.country_of_origin} onChange={e=>setForm({...form, country_of_origin:e.target.value})}/></div>
                <div><Label>Reg No (NDA-ready)</Label><Input value={form.registration_number} onChange={e=>setForm({...form, registration_number:e.target.value})} placeholder="NDA/REG/..."/></div>
                <div><Label>Classification</Label><Select value={form.classification} onChange={e=>setForm({...form, classification:e.target.value})}><option value="OTC">OTC</option><option value="Prescription">Prescription</option><option value="Controlled">Controlled</option><option value="Herbal">Herbal</option><option value="Supplement">Supplement</option></Select></div>
              </div>
            </div>
          )}

          {addStep===3 && (
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-3">
                <div><Label>Reorder Level *</Label><Input type="number" min={0} value={form.reorder_level} onChange={e=>setForm({...form, reorder_level:Number(e.target.value)})}/></div>
                <div><Label>Min Stock</Label><Input type="number" min={0} value={form.min_stock} onChange={e=>setForm({...form, min_stock:Number(e.target.value)})}/></div>
                <div><Label>Max/Target Stock</Label><Input type="number" min={0} value={form.max_stock} onChange={e=>setForm({...form, max_stock:e.target.value})}/></div>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div><Label>Reorder Quantity</Label><Input type="number" min={0} value={form.reorder_quantity} onChange={e=>setForm({...form, reorder_quantity:e.target.value})}/></div>
                <div><Label>Storage Location</Label><Input value={form.storage_location} onChange={e=>setForm({...form, storage_location:e.target.value})} placeholder="Main Store"/></div>
              </div>
              <div className="grid md:grid-cols-3 gap-3">
                <div><Label>Shelf</Label><Input value={form.shelf} onChange={e=>setForm({...form, shelf:e.target.value})}/></div>
                <div><Label>Rack</Label><Input value={form.rack} onChange={e=>setForm({...form, rack:e.target.value})}/></div>
                <div><Label>Bin</Label><Input value={form.bin} onChange={e=>setForm({...form, bin:e.target.value})}/></div>
              </div>
              <div className="grid md:grid-cols-2 gap-4 border rounded p-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.track_batch} onChange={e=>setForm({...form, track_batch:e.target.checked})}/> Track Batch</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.track_expiry} onChange={e=>setForm({...form, track_expiry:e.target.checked})}/> Track Expiry</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.fefo_enabled} onChange={e=>setForm({...form, fefo_enabled:e.target.checked})}/> FEFO Enabled</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.allow_negative_stock} onChange={e=>setForm({...form, allow_negative_stock:e.target.checked})}/> Allow Negative Stock</label>
              </div>
              {editingId && (
                <div className="border rounded p-3 space-y-2 bg-muted/20">
                  <Label>Stock Quantity (Units)</Label>
                  <Input type="number" min={0} value={form.stock_quantity} onChange={e=>setForm({...form, stock_quantity:e.target.value})} placeholder="e.g. 240"/>
                  <p className="text-xs text-muted-foreground">Sets the total stock for this product. Saved as an audited stock adjustment — the difference is applied across batches (FEFO for deductions). Leave blank to keep current stock ({form.original_stock_quantity || 0} units).</p>
                </div>
              )}
              {!editingId && (
                <div className="border rounded p-3 space-y-3 bg-muted/20">
                  <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={form.opening_enabled} onChange={e=>setForm({...form, opening_enabled:e.target.checked})}/> Add opening stock now — creates a FEFO batch, sellable in POS immediately</label>
                  {form.opening_enabled && (
                    <div className="grid md:grid-cols-3 gap-3">
                      <div><Label>Opening Quantity (Units) *</Label><Input type="number" min={0} value={form.opening_quantity} onChange={e=>setForm({...form, opening_quantity:e.target.value})} placeholder="e.g. 240"/></div>
                      <div><Label>Batch Number</Label><Input value={form.opening_batch_number} onChange={e=>setForm({...form, opening_batch_number:e.target.value})} placeholder="auto: OPEN-YYYYMMDD-XXXX"/></div>
                      <div><Label>Expiry Date</Label><Input type="date" min={localDateStr(new Date())} value={form.opening_expiry_date} onChange={e=>setForm({...form, opening_expiry_date:e.target.value})}/></div>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">Leave blank for no opening stock. Batch purchase/selling price uses the Default Purchase Cost &amp; Default Selling Price from Step 4. Stock lands on the first active branch.</p>
                </div>
              )}
              <p className="text-xs text-muted-foreground">Batches/expiry are inventory data — not product master. FEFO uses existing batch logic.</p>
            </div>
          )}

          {addStep===4 && (
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-3">
                <div><Label>Default Purchase Cost {canViewCost ? "" : "(hidden)"}</Label><Input type="number" min={0} value={form.default_purchase_cost} onChange={e=>setForm({...form, default_purchase_cost:e.target.value})} disabled={!canViewCost}/></div>
                <div><Label>Default Selling Price</Label><Input type="number" min={0} value={form.default_selling_price} onChange={e=>setForm({...form, default_selling_price:e.target.value})}/></div>
                <div><Label>Min Selling Price</Label><Input type="number" min={0} value={form.min_selling_price} onChange={e=>setForm({...form, min_selling_price:e.target.value})}/></div>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div><Label>Tax Category</Label><Select value={form.tax_category} onChange={e=>setForm({...form, tax_category:e.target.value})}><option value="standard">Standard</option><option value="zero">Zero</option><option value="exempt">Exempt</option></Select></div>
                <label className="flex items-center gap-2 text-sm mt-6"><input type="checkbox" checked={form.tax_inclusive} onChange={e=>setForm({...form, tax_inclusive:e.target.checked})}/> Tax Inclusive</label>
              </div>
              <p className="text-xs text-muted-foreground">Changing the selling price updates the price on all active stock batches and takes effect in POS immediately. Historical sales preserve their original transaction price — COGS is not rewritten.</p>
            </div>
          )}

          {addStep===5 && (
            <div className="space-y-4">
              <div><Label>Preferred Supplier</Label><Select value={form.preferred_supplier_id} onChange={e=>setForm({...form, preferred_supplier_id:e.target.value})}><option value="">None</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>
              <div><Label>Supplier Product Code</Label><Input value={form.supplier_product_code} onChange={e=>setForm({...form, supplier_product_code:e.target.value})}/></div>
              <p className="text-xs text-muted-foreground">Product supports multiple suppliers via <code>product_suppliers</code> — purchase orders create batches → stock. Preferred supplier guides receiving.</p>
              <div className="flex gap-2"><Button variant="outline" onClick={()=> window.location.href="/suppliers"}><Truck className="h-4 w-4 mr-2"/>Manage Suppliers</Button></div>
            </div>
          )}

          {addStep===6 && (
            <div className="space-y-3 text-sm">
              <Card><CardContent className="p-4 space-y-1"><p><strong>Name:</strong> {form.name} {form.strength && `${form.strength}${form.strength_unit}`} ({form.dosage_form||"—"})</p><p><strong>SKU:</strong> {form.sku||"—"} • <strong>Barcode:</strong> {form.barcode||"—"} • <strong>Type:</strong> {form.product_type}</p><p><strong>Category:</strong> {categoryOptions.find((c:any)=>c.id===form.category_id)?.name || form.category_id || "—"} • <strong>Manuf:</strong> {form.manufacturer||"—"} • <strong>Reg:</strong> {form.registration_number||"—"}</p><p><strong>Selling Unit:</strong> {sellingUnitName(form.unit_id) || "—"}</p><p><strong>Stock:</strong> Reorder {form.reorder_level} • Min {form.min_stock} • Max {form.max_stock||"—"} • Loc {form.storage_location||"—"} {form.shelf&&`S:${form.shelf}`} </p><p><strong>Pricing:</strong> Cost {form.default_purchase_cost||"—"} • Sell {form.default_selling_price||"—"} • Tax {form.tax_category}</p><p><strong>Supplier:</strong> {suppliers.find(s=>s.id===form.preferred_supplier_id)?.name||"—"}</p>{!editingId && form.opening_enabled && Number(form.opening_quantity)>0 && <p><strong>Opening stock:</strong> {form.opening_quantity} units{form.opening_batch_number?` · Batch ${form.opening_batch_number}`:''} · Exp {form.opening_expiry_date||"auto +2y"}</p>}{editingId && String(form.stock_quantity).trim()!=="" && <p><strong>Stock quantity:</strong> {form.stock_quantity} units {Number(form.stock_quantity)!==Number(form.original_stock_quantity) ? `(adjusting from ${form.original_stock_quantity||0})` : `(unchanged)`}</p>}</CardContent></Card>

              {editingId && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Batches / Expiry Dates</CardTitle>
                    <CardDescription>Edit batch number or correct expiry from the same product edit flow.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {(detail?.product?.id === editingId ? (detail?.batches ?? []) : []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">{detail?.product?.id === editingId ? "No batches for this product." : "Loading batches..."}</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-auto pr-1">
                        {(detail?.batches ?? []).map((b:any)=> (
                          <div key={b.id} className="grid gap-2 md:grid-cols-[1fr_180px_auto] items-end border rounded p-2">
                            <div>
                              <Label className="text-xs">Batch Number</Label>
                              <Input value={b.batch_number ?? ""} disabled={!canEditBatchNumber || !!b._savingBatch || !isOnline} onChange={e=>setDetail((d:any)=> d ? ({...d, batches: (d.batches||[]).map((x:any)=> x.id===b.id ? {...x, batch_number: e.target.value} : x)}) : d)} />
                              <p className="text-[10px] text-muted-foreground mt-1">Qty {Number(b.quantity_available ?? 0)} · Current expiry {formatExpiryDate(b.expiry_date)}</p>
                            </div>
                            <div>
                              <Label className="text-xs">Expiry Date</Label>
                              <Input type="date" value={String(b.expiry_date ?? "").slice(0,10)} disabled readOnly />
                            </div>
                            <div className="flex gap-2 flex-wrap">
                              <Button size="sm" variant="outline" disabled={!canEditBatchNumber || !isOnline || !!b._savingBatch} onClick={async()=>{
                                const next = String(b.batch_number ?? "").trim();
                                if(!next) return alert("Batch number is required");
                                setDetail((d:any)=> d ? ({...d, batches: d.batches.map((x:any)=> x.id===b.id ? {...x, _savingBatch:true} : x)}) : d);
                                try{
                                  const res = await fetch('/api/batches/update', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ id: b.id, batch_number: next }) });
                                  const j = await res.json().catch(()=>({}));
                                  if(!res.ok) throw new Error(j.error || 'Failed to save batch');
                                  await Promise.all([
                                    invalidateCache(editingId ? "/api/products?id=" + editingId : "/api/products"),
                                    invalidateCache("/api/products"),
                                    invalidateCache("/api/inventory"),
                                  ]);
                                  fetchProducts();
                                  alert('Batch number updated');
                                }catch(e:any){ alert(e?.message || 'Failed to save batch'); }
                                finally{ setDetail((d:any)=> d ? ({...d, batches: d.batches.map((x:any)=> x.id===b.id ? {...x, _savingBatch:false} : x)}) : d); }
                              }}>{b._savingBatch ? 'Saving...' : 'Save Batch No.'}</Button>
                              <Button size="sm" variant="outline" disabled={!canCorrectExpiry || !isOnline} onClick={()=>setCorrectingBatch(b)}>Correct Expiry</Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-muted-foreground">Batch number edits are permission-controlled and audited. Expiry changes require the audited correction flow (reason required). To change stock quantity, use the Stock Quantity field above.</p>
                  </CardContent>
                </Card>
              )}

              <p className="text-xs text-muted-foreground">Review - go back to edit any step. Saving updates the product master fields. Price changes reprice active batches for POS; historical sales keep their original price.</p>
            </div>
          )}

          <div className="flex justify-between gap-2 mt-4">
            <Button variant="outline" disabled={addStep===1} onClick={()=>setAddStep(s=>s-1)}>Back</Button>
            {addStep<6 ? <Button onClick={()=>setAddStep(s=>s+1)}>Next</Button> : <Button onClick={submitAdd} disabled={saving || !form.name.trim()}>{saving?"Saving...": editingId ? "Update Product" : "Create Product"}</Button>}
          </div>
        </DialogContent>
      </Dialog>

      {/* Import */}
      <Dialog open={showImport} onOpenChange={(o)=>{ if(importing) return; setShowImport(o); if(!o){ setImportRows([]); setImportErrors([]); } }}>
        <DialogContent className="max-w-2xl bg-card">
          <DialogHeader><DialogTitle>Bulk Import - CSV</DialogTitle><DialogDescription>Quick import: only Product Name is required. Other fields are optional and can be edited later.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-2"><Button variant="outline" onClick={downloadTemplate} disabled={importing}><Download className="h-4 w-4 mr-2"/>Download Template</Button><label className="flex-1"><Input type="file" accept=".csv" onChange={handleImportFile} disabled={importing}/></label></div>
            <Card><CardContent className="p-4 text-xs space-y-2">
              <p className="font-medium text-sm">Simple CSV (minimal)</p>
              <p><strong>Required:</strong> Product Name.</p>
              <p><strong>Optional (recommended):</strong> Selling Unit, Quantity, Selling Price. You can also include Purchase Cost, SKU, Barcode, Category, Brand, Generic Name, etc.</p>
              <p><strong>How it works:</strong> Quantity (if &gt; 0) is added as opening stock on the first active branch. Selling Unit is saved as the product unit. Blank optional fields are fine - you can complete details later from Products/Purchases.</p>
              <p><strong>Duplicates:</strong> if a product name already exists, you will be asked to skip it. SKU/Barcode must be unique when provided. Rows with errors are skipped.</p>
            </CardContent></Card>
            {importRows.length>0 && <Card><CardContent className="p-4"><p className="text-sm mb-2">Preview: {importRows.length} rows - Valid: {importRows.length - importErrors.filter((e:any)=>e.row>0).length} - Errors: {importErrors.filter((e:any)=>e.row>0).length}</p><div className="max-h-40 overflow-auto border rounded">{importRows.slice(0,8).map((r:any,i:number)=>{ const rowErr=importErrors.find((e:any)=>e.row===i+2); return <div key={i} className="text-xs p-1 border-b">{r.name || "(missing name)"}{r.selling_unit ? ` - ${r.selling_unit}` : ""}{r.quantity ? ` - Qty ${r.quantity}` : ""}{r.selling_price ? ` - Price ${r.selling_price}` : ""} {rowErr && <Badge variant="destructive">Error</Badge>}</div>; })}</div>{importErrors.length>0 && <div className="mt-2 space-y-1">{importErrors.map((e:any,i:number)=><p key={i} className="text-xs text-destructive">Row {e.row}: {e.error}</p>)}</div>}</CardContent></Card>}
            <div className="flex gap-2"><Button variant="outline" onClick={()=>{ setShowImport(false); setImportRows([]); setImportErrors([]); }} disabled={importing}>Cancel</Button><Button onClick={commitImport} disabled={importing || importRows.length===0}>{importing ? `Importing...${importProgress ? ` (${importProgress.done}/${importProgress.total})` : ""}` : `Import Valid (${Math.max(0, importRows.length - importErrors.filter((e:any)=>e.row>0).length)})`}</Button></div>
          </div>
        </DialogContent>
      </Dialog>

      <BatchExpiryCorrectionDialog
        open={!!correctingBatch}
        onOpenChange={(open)=>{ if(!open) setCorrectingBatch(null); }}
        batch={correctingBatch}
        productName={detail?.product?.name}
        productIdentifier={detail?.product?.sku || detail?.product?.barcode || undefined}
        canCorrect={canCorrectExpiry}
        isOnline={isOnline}
        onCorrected={afterExpiryCorrection}
      />
    </div>
  );
}
