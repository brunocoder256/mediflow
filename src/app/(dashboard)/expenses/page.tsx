"use client";
import * as React from "react";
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
import { StatCard } from "@/components/ui/stat-card";
import { Search, Plus, DollarSign, Eye, Edit, Trash2, Download, Wifi, WifiOff, RefreshCw, Receipt, Building2, Users, Calendar, CreditCard, FileText, History, Undo2, Copy, Printer, Paperclip, AlertTriangle, TrendingUp } from "lucide-react";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { useSessionContext } from "@/hooks/session-context";
import { queueExpenseCreate, queueExpenseAction, queueExpenseUpdate, queueExpenseDelete, getExpensePendingCount } from "@/lib/offline/sync";
import { usePendingExpenses, useMediflowSynced } from "@/lib/offline/pending-overlay";
import { cachedFetch, invalidateCache } from "@/lib/offline/cached-fetch";
import { isHttpUrl, isUuid, toCsv } from "@/lib/expenses-format";

type Expense = { id:string; expense_number?:string; expense_date:string; category:string; category_id?:string; supplier_id?:string; description:string; amount:number; tax_amount?:number; total_amount?:number; payment_method:string; payment_account_id?:string; payment_status:string; approval_status:string; posting_status:string; branch_id:string; reference_number?:string; notes?:string; created_by?:string; suppliers?:{name:string}; branches?:{name:string}; expense_categories?:{name:string; code:string} };

const EXPENSE_PERMISSIONS = {
  create: "expenses.create",
  approve: "expenses.approve",
  pay: "expenses.pay",
  void: "expenses.void",
} as const;

const makeEmptyForm = (branchId = "", categoryId = "") => ({
  branch_id: branchId,
  category_id: categoryId,
  supplier_id: "",
  description: "",
  reference_number: "",
  notes: "",
  amount: "",
  tax_amount: "0",
  tax_inclusive: false,
  currency: "UGX",
  exchange_rate: "1",
  payment_method: "CASH",
  payment_account_id: "",
  expense_date: new Date().toISOString().slice(0,10),
  lines: [] as any[],
});

const emptyAttachment = () => ({ file_name: "", file_url: "", document_type: "RECEIPT" });

export default function ExpensesPage(){
  const {isOnline}=useOnlineStatus();
  const { me } = useSessionContext();
  const pendingExpenses = usePendingExpenses();
  const [loading,setLoading]=React.useState(true);
  const [q,setQ]=React.useState("");
  const [debouncedQ,setDebouncedQ]=React.useState("");
  const [branchFilter,setBranchFilter]=React.useState("all");
  const [catFilter,setCatFilter]=React.useState("all");
  const [payMethodFilter,setPayMethodFilter]=React.useState("all");
  const [approvalFilter,setApprovalFilter]=React.useState("all");
  const [paymentStatusFilter,setPaymentStatusFilter]=React.useState("all");
  const [supplierFilter,setSupplierFilter]=React.useState("all");
  const [dateFrom,setDateFrom]=React.useState("");
  const [dateTo,setDateTo]=React.useState("");
  const [amountMin,setAmountMin]=React.useState("");
  const [amountMax,setAmountMax]=React.useState("");
  const [page,setPage]=React.useState(1);
  const [data,setData]=React.useState<Expense[]>([]);
  const [count,setCount]=React.useState(0);
  const [summary,setSummary]=React.useState<any>(null);
  const [kpi,setKpi]=React.useState<any>(null);
  const [categories,setCategories]=React.useState<any[]>([]);
  const [suppliers,setSuppliers]=React.useState<any[]>([]);
  const [branches,setBranches]=React.useState<any[]>([]);
  const [cashAccounts,setCashAccounts]=React.useState<any[]>([]);
  const [showCreate,setShowCreate]=React.useState(false);
  const [showDetail,setShowDetail]=React.useState<Expense|null>(null);
  const [detailData,setDetailData]=React.useState<any>(null);
  const [detailTab,setDetailTab]=React.useState("overview");
  const [showEdit,setShowEdit]=React.useState<Expense|null>(null);
  const [pendingCount,setPendingCount]=React.useState(0);
  const [createTab,setCreateTab]=React.useState("basic");
  const [permissions,setPermissions]=React.useState<string[]|null>(null);
  const [busy,setBusy]=React.useState<string|null>(null);
  const [showPay,setShowPay]=React.useState<Expense|null>(null);
  const [payForm,setPayForm]=React.useState({payment_account_id:"", payment_method:"CASH"});
  const perPage=20;

  // form state
  const [form,setForm]=React.useState(makeEmptyForm());
  const [editForm,setEditForm]=React.useState<any>({});
  const [attachForm,setAttachForm]=React.useState(emptyAttachment());
  const [createAttachment,setCreateAttachment]=React.useState(emptyAttachment());
  const [rejectReason,setRejectReason]=React.useState("");
  const [reverseReason,setReverseReason]=React.useState("");
  const [showReject,setShowReject]=React.useState<Expense|null>(null);
  const [showReverse,setShowReverse]=React.useState<Expense|null>(null);

  const can=(code:string)=>{
    if(permissions===null) return false;
    if(permissions.includes(code)) return true;
    return code.startsWith("expenses.") && permissions.includes("users.manage");
  };
  const canCreate=can(EXPENSE_PERMISSIONS.create);
  const canApprove=can(EXPENSE_PERMISSIONS.approve);
  const canPay=can(EXPENSE_PERMISSIONS.pay);
  const canVoid=can(EXPENSE_PERMISSIONS.void);

  React.useEffect(()=>{
    setPermissions(Array.isArray(me?.permissions) ? me.permissions : null);
  },[me]);

  React.useEffect(()=>{ const id=setTimeout(()=>setDebouncedQ(q),300); return ()=>clearTimeout(id); },[q]);
  React.useEffect(()=>{
    getExpensePendingCount().then(c=>setPendingCount(c)).catch(()=>{});
    const id=setInterval(()=> getExpensePendingCount().then(c=>setPendingCount(c)).catch(()=>{}), 5000);
    return ()=>clearInterval(id);
  },[]);
  React.useEffect(()=>{
    if(!form.branch_id) return;
    cachedFetch<any>(`/api/cash?registers=1&branch_id=${form.branch_id}`)
      .then((r:any)=> setCashAccounts(Array.isArray(r)?r:(r?.data??[])))
      .catch(()=>{});
  },[form.branch_id]);

  const resetCreateForm=React.useCallback(()=>{
    try {
      const branchId = Array.isArray(branches) && branches[0]?.id ? branches[0].id : "";
      const categoryId = Array.isArray(categories) && categories[0] ? (categories[0].value ?? categories[0].id ?? "") : "";
      setForm(makeEmptyForm(branchId, categoryId));
      setCreateAttachment(emptyAttachment());
      setCreateTab("basic");
    } catch (e) {
      setForm(makeEmptyForm());
      setCreateAttachment(emptyAttachment());
      setCreateTab("basic");
    }
  },[branches, categories]);

  const fetchAll=React.useCallback(async()=>{
    setLoading(true);
    try{
    const params=new URLSearchParams();
    if(branchFilter!=="all") params.set("branch_id", branchFilter);
    if(catFilter!=="all") params.set("category_id", catFilter);
    if(supplierFilter!=="all") params.set("supplier_id", supplierFilter);
    if(payMethodFilter!=="all") params.set("payment_method", payMethodFilter);
    if(approvalFilter!=="all") params.set("approval_status", approvalFilter);
    if(paymentStatusFilter!=="all") params.set("payment_status", paymentStatusFilter);
    if(debouncedQ) params.set("search", debouncedQ);
    if(dateFrom) params.set("date_from", dateFrom);
    if(dateTo) params.set("date_to", dateTo);
    if(amountMin) params.set("amount_min", amountMin);
    if(amountMax) params.set("amount_max", amountMax);
    params.set("page", String(page));
    params.set("perPage", String(perPage));
    const [ex, catRes, supRes, setRes, kpiRes]=await Promise.all([
      cachedFetch(`/api/expenses?${params.toString()}`, undefined, { forceNetwork: isOnline, staleWhileRevalidateMs: 0 }).then((j:any)=>j).catch(()=>({data:[], count:0})),
      cachedFetch(`/api/expenses?categories=1`).then((j:any)=>j).catch(async()=> {
        try {
          const r = await fetch('/api/expenses?categories=1');
          if (r.ok) return await r.json();
        } catch {}
        return [
          { value: 'rent', label: 'Rent', code: 'RENT' },
          { value: 'utilities', label: 'Utilities', code: 'UTILITIES' },
          { value: 'supplies', label: 'Supplies', code: 'SUPPLIES' },
          { value: 'transport', label: 'Transport', code: 'TRANSPORT' },
          { value: 'fuel', label: 'Fuel', code: 'FUEL' },
          { value: 'other', label: 'Other', code: 'OTHER' },
        ];
      }),
      cachedFetch(`/api/suppliers`).then((j:any)=>j).catch(()=>[]),
      cachedFetch(`/api/settings`).then((j:any)=>j).catch(()=>({branches:[]})),
      cachedFetch(`/api/expenses?kpi=1${branchFilter!=="all"?`&branch_id=${branchFilter}`:""}`, undefined, { forceNetwork: isOnline, staleWhileRevalidateMs: 0 }).then((j:any)=>j).catch(()=>null),
    ]);
    const list = ex.data ?? [];
    setData(list);
    setCount(ex.count ?? list.length);
    setSummary(ex.summary ?? null);
    setKpi(kpiRes);
    let cats = Array.isArray(catRes) ? catRes : (catRes?.data ?? catRes);
    if (!Array.isArray(cats) || cats.length === 0) {
      try {
        const r = await fetch('/api/expenses?categories=1');
        if (r.ok) {
          const j = await r.json();
          cats = Array.isArray(j) ? j : (j?.data ?? []);
        }
      } catch {}
      if (!Array.isArray(cats) || cats.length === 0) {
        cats = [
          { value: 'rent', label: 'Rent', code: 'RENT' },
          { value: 'utilities', label: 'Utilities', code: 'UTILITIES' },
          { value: 'supplies', label: 'Supplies', code: 'SUPPLIES' },
          { value: 'transport', label: 'Transport', code: 'TRANSPORT' },
          { value: 'fuel', label: 'Fuel', code: 'FUEL' },
          { value: 'other', label: 'Other', code: 'OTHER' },
        ];
      }
    }
    setCategories(cats);
    const supList = Array.isArray(supRes) ? supRes : (supRes.data ?? []);
    setSuppliers(supList);
    const br = setRes.branches ?? [];
    setBranches(br);
    // cash accounts: registers + fallback
    try{
      const r = await cachedFetch<any>(`/api/cash?registers=1${branchFilter!=="all"?`&branch_id=${branchFilter}`:""}`);
      setCashAccounts(Array.isArray(r)?r: r.data ?? []);
    }catch{}
    if(!form.branch_id && br?.[0]?.id) setForm(f=>({...f, branch_id: br[0].id}));
    if(!form.category_id && cats?.[0]) setForm(f=>({...f, category_id: cats[0].value ?? cats[0].id ?? ""}));
    } finally {
      setLoading(false);
    }
  },[branchFilter, catFilter, supplierFilter, payMethodFilter, approvalFilter, paymentStatusFilter, debouncedQ, dateFrom, dateTo, amountMin, amountMax, page, isOnline]);
  React.useEffect(()=>{ fetchAll(); },[fetchAll]);

  const invalidateExpensesCache = React.useCallback(async () => {
    await Promise.all([
      invalidateCache("/api/expenses"),
      invalidateCache("/api/dashboard"),
      invalidateCache("/api/reports"),
    ]);
  }, []);
  const reloadExpenses = React.useCallback(async () => {
    if (isOnline) await invalidateExpensesCache();
    await fetchAll();
  }, [fetchAll, invalidateExpensesCache, isOnline]);

  useMediflowSynced(()=>{ reloadExpenses(); });

  const mergedData = React.useMemo(()=> [...(pendingExpenses as any[]), ...data], [pendingExpenses, data]);

  const addLine=()=> setForm({...form, lines:[...form.lines, {category_id:form.category_id ?? "", description:"", amount:0, tax_amount:0}]});
  const updateLine=(i:number, patch:any)=> setForm({...form, lines: form.lines.map((l,idx)=> idx===i ? {...l, ...patch}: l)});
  const removeLine=(i:number)=> setForm({...form, lines: form.lines.filter((_,idx)=>idx!==i)});

  const submitCreate=async()=>{
    if(busy) return;
    if(!canCreate) return alert("You do not have permission to create expenses.");
    const selectedCategory = categories.find(c=> (c.value??c.id)===form.category_id);
    const categoryId = isUuid(form.category_id) ? form.category_id : undefined;
    const categoryText = (selectedCategory?.code ?? selectedCategory?.label ?? selectedCategory?.name ?? (!isUuid(form.category_id) ? String(form.category_id).trim() : "")) || undefined;
    const amount = Number(form.amount);
    const tax = Number(form.tax_amount ?? 0);
    const total = form.tax_inclusive ? amount : amount + tax;
    const attachmentRequested = !!(createAttachment.file_name || createAttachment.file_url);
    const lines = form.lines.map(l=>({
      category_id: isUuid(l.category_id) ? l.category_id : undefined,
      description: l.description || undefined,
      amount: Number(l.amount),
      tax_amount: Number(l.tax_amount ?? 0),
    }));
    const payload:any = {
      branch_id: form.branch_id,
      category_id: categoryId ?? null,
      category: categoryText,
      supplier_id: isUuid(form.supplier_id) ? form.supplier_id : null,
      description: form.description.trim(),
      reference_number: form.reference_number.trim() || null,
      amount,
      tax_amount: tax,
      tax_inclusive: !!form.tax_inclusive,
      currency: form.currency || "UGX",
      exchange_rate: Number(form.exchange_rate ?? 1) || 1,
      payment_method: form.payment_method || "CASH",
      payment_account_id: isUuid(form.payment_account_id) ? form.payment_account_id : null,
      expense_date: form.expense_date,
      notes: form.notes.trim() || null,
      lines: lines.length ? lines : undefined,
      idempotency_key: isOnline ? crypto.randomUUID() : undefined,
    };
    if(!payload.branch_id) return alert("Branch is required.");
    if(!payload.category_id && !payload.category) return alert("Expense type/category is required.");
    if(!payload.description) return alert("Description is required.");
    if(!Number.isFinite(amount) || amount <= 0) return alert("Amount must be greater than 0.");
    if(!Number.isFinite(tax) || tax < 0) return alert("Tax cannot be negative.");
    if(!payload.expense_date || Number.isNaN(new Date(payload.expense_date).getTime())) return alert("A valid expense date is required.");
    if(lines.length){
      if(lines.some(l => !Number.isFinite(l.amount) || l.amount <= 0)) return alert("Each line amount must be greater than 0.");
      const lineTotal = lines.reduce((s,l)=> s + l.amount + l.tax_amount, 0);
      if(Math.abs(lineTotal-total)>0.01) return alert(`Line total ${lineTotal.toLocaleString()} must equal expense total ${total.toLocaleString()}`);
    }
    if(attachmentRequested){
      if(!createAttachment.file_name.trim() || !createAttachment.file_url.trim()) return alert("Enter both receipt file name and URL, or leave both blank.");
      if(!isHttpUrl(createAttachment.file_url)) return alert("Receipt URL must start with http:// or https://");
    }
    setBusy("create");
    try{
      if(!isOnline){
        await queueExpenseCreate(payload as any);
        alert("Offline — expense queued locally (Pending Sync). Will sync when online with idempotency." + (attachmentRequested ? " Attach the receipt after it syncs." : ""));
        setShowCreate(false);
        resetCreateForm();
        setPendingCount(c=>c+1);
        return;
      }
      const r=await fetch("/api/expenses",{method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)});
      const j=await r.json().catch(()=>({}));
      if(!r.ok){ alert(j.error || "Failed to create expense."); return; }
      let warning = j.warning ?? null;
      if(attachmentRequested && !j.idempotent_replay){
        const ar=await fetch("/api/expenses",{method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({expense_id:j.id, ...createAttachment})});
        const aj=await ar.json().catch(()=>({}));
        if(!ar.ok) warning = [warning, `Expense saved, but receipt attachment failed: ${aj.error ?? "unknown error"}`].filter(Boolean).join("\n");
      }
      if(warning) alert(warning);
      setShowCreate(false);
      resetCreateForm();
      await reloadExpenses();
    }catch(e:any){
      alert(e?.message || "Network error while creating the expense.");
    }finally{
      setBusy(null);
    }
  };

  const openDetail=async(p:Expense)=>{
    setShowDetail(p);
    setDetailTab("overview");
    if((p as any).pendingSync){ setDetailData({ ...(p as any) }); return; }
    try{
      const j=await cachedFetch<any>(`/api/expenses?id=${p.id}`, undefined, { forceNetwork: isOnline, staleWhileRevalidateMs: 0 });
      const looksLikeDetail = j && typeof j === "object" && !Array.isArray(j) && (j.id === p.id || ("expense_date" in j && "amount" in j));
      setDetailData(looksLikeDetail ? j : { ...p, ...(j && j.id === p.id ? j : {}) });
    }catch{
      try {
        const cached = await cachedFetch<any>(`/api/expenses?id=${p.id}`);
        const looksLikeDetail = cached && typeof cached === "object" && !Array.isArray(cached) && (cached.id === p.id || ("expense_date" in cached && "amount" in cached));
        setDetailData(looksLikeDetail ? cached : p);
      } catch {
        setDetailData(p);
      }
    }
  };
  const refreshAfterAction=async()=>{
    await reloadExpenses();
    if(showDetail) await openDetail(showDetail);
  };
  const openEdit=(e:Expense)=>{
    setShowEdit(e);
    setEditForm({
      description:e.description ?? "",
      amount:String(e.amount ?? ""),
      tax_amount:String(e.tax_amount ?? 0),
      tax_inclusive:!!(e as any).tax_inclusive,
      category_id:(e as any).category_id ?? "",
      supplier_id:e.supplier_id ?? "",
      expense_date:String(e.expense_date ?? "").slice(0,10),
      payment_method:e.payment_method ?? "CASH",
      payment_account_id:(e as any).payment_account_id ?? "",
      reference_number:(e as any).reference_number ?? "",
      notes:(e as any).notes ?? "",
    });
  };
  const openPay=(e:Expense)=>{
    if(!canPay) return alert("You do not have permission to pay expenses.");
    setShowPay(e);
    setPayForm({
      payment_account_id:(e as any).payment_account_id ?? cashAccounts[0]?.id ?? "",
      payment_method:e.payment_method ?? "CASH",
    });
  };
  const handleAction=async(id:string, action:string, extra?:any)=>{
    if(busy) return;
    const permission = action==='approve'||action==='reject' ? EXPENSE_PERMISSIONS.approve
      : action==='pay'||action==='post' ? EXPENSE_PERMISSIONS.pay
      : action==='submit'||action==='reopen' ? EXPENSE_PERMISSIONS.create
      : EXPENSE_PERMISSIONS.void;
    if(!can(permission)) return alert(`You do not have permission to ${action} expenses.`);
    if(action==='approve' && !confirm("Approve this expense?")) return;
    if(action==='cancel' && !confirm("Cancel this expense?")) return;
    setBusy(`action:${id}:${action}`);
    const body:any={id, action, ...extra};
    try{
      if(!isOnline){
        await queueExpenseAction(id, action, extra);
        alert(`${action} queued offline — will sync when back online.`);
        await refreshAfterAction();
        setShowReject(null); setShowReverse(null); setShowPay(null);
        setRejectReason(""); setReverseReason("");
        return;
      }
      const r=await fetch("/api/expenses",{method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
      const j=await r.json().catch(()=>({}));
      if(!r.ok){ alert(j.error || `Failed to ${action} expense.`); return; }
      await refreshAfterAction();
      setShowReject(null); setShowReverse(null); setShowPay(null);
      setRejectReason(""); setReverseReason("");
    }catch(e:any){
      alert(e?.message || "Network error while updating the expense.");
    }finally{
      setBusy(null);
    }
  };
  const handleEdit=async()=>{
    if(!showEdit || busy) return;
    if(!canCreate) return alert("You do not have permission to edit expenses.");
    const payload:any={...editForm};
    payload.description=String(payload.description ?? "").trim();
    payload.amount=Number(payload.amount);
    payload.tax_amount=Number(payload.tax_amount ?? 0);
    if(!payload.description) return alert("Description is required.");
    if(!Number.isFinite(payload.amount) || payload.amount <= 0) return alert("Amount must be greater than 0.");
    if(!Number.isFinite(payload.tax_amount) || payload.tax_amount < 0) return alert("Tax cannot be negative.");
    if(payload.category_id && !isUuid(payload.category_id)) delete payload.category_id;
    if(payload.supplier_id && !isUuid(payload.supplier_id)) payload.supplier_id=null;
    if(payload.payment_account_id && !isUuid(payload.payment_account_id)) payload.payment_account_id=null;
    if(!payload.expense_date) delete payload.expense_date;
    setBusy("edit");
    try{
      if(!isOnline){
        await queueExpenseUpdate(showEdit.id, payload);
        alert("Edit queued offline — will sync when back online.");
        setShowEdit(null); await refreshAfterAction(); return;
      }
      const r=await fetch(`/api/expenses?id=${showEdit.id}`,{method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)});
      const j=await r.json().catch(()=>({}));
      if(!r.ok){ alert(j.error || "Failed to save changes."); return; }
      setShowEdit(null); await refreshAfterAction();
    }catch(e:any){
      alert(e?.message || "Network error while saving the expense.");
    }finally{
      setBusy(null);
    }
  };
  const handleDelete=async(e:Expense)=>{
    if(busy) return;
    if(!canVoid) return alert("You do not have permission to delete expenses.");
    if(!confirm(`Delete draft ${e.expense_number ?? e.id.slice(0,8)}? This cannot be undone.`)) return;
    setBusy(`delete:${e.id}`);
    try{
      if(!isOnline){
        await queueExpenseDelete(e.id);
        alert("Delete queued offline — will sync when back online.");
      } else {
        const r=await fetch(`/api/expenses?id=${encodeURIComponent(e.id)}`,{method:"DELETE"});
        const j=await r.json().catch(()=>({}));
        if(!r.ok){ alert(j.error || "Failed to delete expense."); return; }
      }
      if(showDetail?.id===e.id) setShowDetail(null);
      await reloadExpenses();
    }catch(err:any){
      alert(err?.message || "Network error while deleting the expense.");
    }finally{
      setBusy(null);
    }
  };
  const handleDuplicate=async(id:string)=>{
    if(busy) return;
    if(!canCreate) return alert("You do not have permission to duplicate expenses.");
    if(!confirm("Duplicate this expense as new DRAFT?")) return;
    if(!isOnline) return alert("Duplicating needs a connection — retry when online.");
    setBusy(`duplicate:${id}`);
    try{
      const r=await fetch("/api/expenses",{method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({duplicate_id:id})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) alert(j.error || "Failed to duplicate expense."); else { alert(`Duplicated as ${j.expense_number ?? j.id}`); await reloadExpenses(); }
    }catch(e:any){
      alert(e?.message || "Network error while duplicating the expense.");
    }finally{
      setBusy(null);
    }
  };
  const handleAttach=async()=>{
    if(!showDetail || busy) return;
    if(!canCreate) return alert("You do not have permission to change expense receipts.");
    if(!attachForm.file_name.trim() || !attachForm.file_url.trim()) return alert("File name and URL required");
    if(!isHttpUrl(attachForm.file_url)) return alert("File URL must start with http:// or https://");
    if(!isOnline) return alert("Attachments need a connection — please retry when online.");
    setBusy("attach");
    try{
      const r=await fetch("/api/expenses",{method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({expense_id: showDetail.id, ...attachForm})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) alert(j.error || "Failed to attach receipt."); else { setAttachForm(emptyAttachment()); await reloadExpenses(); await openDetail(showDetail); }
    }catch(e:any){
      alert(e?.message || "Network error while attaching the receipt.");
    }finally{
      setBusy(null);
    }
  };
  const handlePrint=()=>{
    if(!detailData) return;
    const w=window.open("","_blank");
    if(!w) return alert("Print window was blocked. Allow pop-ups and try again.");
    const html = (value: unknown) => String(value ?? "—").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c] ?? c)).replace(/\n/g,"<br/>");
    const expenseNumber = detailData.expense_number ?? detailData.id?.slice(0,8) ?? "—";
    const branchName = detailData.branches?.name ?? detailData.branch_id?.slice(0,6) ?? "—";
    const lineRows = (detailData.lines ?? []).map((l:any)=>`<tr><td>${html(l.description ?? l.category_id ?? "—")}</td><td>UGX ${Number(l.amount ?? 0).toLocaleString()}</td><td>UGX ${Number(l.tax_amount ?? 0).toLocaleString()}</td><td>UGX ${Number(l.total_amount ?? l.amount ?? 0).toLocaleString()}</td></tr>`).join("");
    w.document.write(`<html><head><title>Expense ${html(expenseNumber)}</title><style>body{font-family:sans-serif;padding:20px}h1{font-size:18px}table{width:100%;border-collapse:collapse;margin:12px 0}td,th{border:1px solid #ddd;padding:8px;text-align:left}</style></head><body><h1>Expense ${html(expenseNumber)}</h1><p>Date: ${html(new Date(detailData.expense_date).toLocaleDateString())} • Branch: ${html(branchName)} • Category: ${html(detailData.category)}</p><table><tr><th>Description</th><td>${html(detailData.description)}</td></tr><tr><th>Amount</th><td>UGX ${Number(detailData.amount ?? 0).toLocaleString()}</td></tr><tr><th>Tax</th><td>UGX ${Number(detailData.tax_amount??0).toLocaleString()}</td></tr><tr><th>Total</th><td><strong>UGX ${Number(detailData.total_amount??detailData.amount??0).toLocaleString()}</strong></td></tr><tr><th>Payment</th><td>${html(detailData.payment_method)} • ${html(detailData.payment_status)}</td></tr><tr><th>Approval</th><td>${html(detailData.approval_status)}</td></tr><tr><th>Reference</th><td>${html(detailData.reference_number)}</td></tr></table>${lineRows ? `<table><thead><tr><th>Line</th><th>Amount</th><th>Tax</th><th>Total</th></tr></thead><tbody>${lineRows}</tbody></table>` : ""}<p>${html(detailData.notes)}</p><script>window.print()</script></body></html>`);
    w.document.close();
  };
  const badgeApproval=(s:string)=>{
    if(s==="DRAFT") return <Badge variant="secondary">Draft</Badge>;
    if(s==="PENDING_APPROVAL"||s==="PENDING") return <Badge className="bg-amber-500 text-white">Pending</Badge>;
    if(s==="APPROVED") return <Badge variant="success">Approved</Badge>;
    if(s==="REJECTED") return <Badge variant="destructive">Rejected</Badge>;
    if(s==="CANCELLED") return <Badge variant="destructive">Cancelled</Badge>;
    if(s==="REVERSED") return <Badge variant="destructive">Reversed</Badge>;
    return <Badge variant="outline">{s}</Badge>;
  };
  const badgePayment=(s:string)=>{
    if(s==="PAID") return <Badge variant="success">Paid</Badge>;
    if(s==="UNPAID") return <Badge variant="warning">Unpaid</Badge>;
    if(s==="PARTIALLY_PAID") return <Badge className="bg-amber-500 text-white">Partial</Badge>;
    return <Badge variant="outline">{s}</Badge>;
  };
  const totalPages=Math.max(1, Math.ceil(count/perPage));

  return (
    <div className="space-y-6">
      <PageHeader icon={DollarSign} title="Expenses" description="Operating costs → Expense Account → Payment Account → Ledger • Expense ≠ Purchase • Expense ≠ Supplier Bill • Expense ≠ Payment">
        <Badge variant={isOnline?"success":"warning"} className="gap-1">{isOnline ? <Wifi className="h-3 w-3"/> : <WifiOff className="h-3 w-3"/>}{isOnline?"Online":"Offline"}</Badge>
        {pendingCount>0 && <Badge variant="warning">{pendingCount} pending sync</Badge>}
        <Button variant="outline" size="sm" onClick={fetchAll} disabled={loading}><RefreshCw className="h-4 w-4 mr-2"/>Refresh</Button>
        {canCreate && <Button onClick={()=>{ resetCreateForm(); setShowCreate(true); }}><Plus className="h-4 w-4 mr-2"/>New Expense</Button>}
      </PageHeader>

      {/* KPIs */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={DollarSign} title="Total Expenses" value={`UGX ${(kpi?.total ?? summary?.total ?? 0).toLocaleString()}`} description={`${count} transactions • Respects branch/date`}/>
        <StatCard icon={Calendar} title="Today / Week / Month" value={`UGX ${(kpi?.todayTotal ?? 0).toLocaleString()}`} description={`Week UGX ${(kpi?.weekTotal ?? 0).toLocaleString()} • Month UGX ${(kpi?.monthTotal ?? 0).toLocaleString()}`}/>
        <StatCard icon={AlertTriangle} title="Pending / Approved Unpaid" value={`UGX ${(kpi?.pendingApproval ?? 0).toLocaleString()}`} description={`Pending approval • Approved unpaid UGX ${(kpi?.approvedUnpaid ?? 0).toLocaleString()}`}/>
        <StatCard icon={TrendingUp} title="Largest Category / Petty" value={kpi?.largestCategory ?? "—"} description={`UGX ${(kpi?.largestValue ?? 0).toLocaleString()} • Petty ${kpi?.pettyBalance!=null ? `UGX ${Number(kpi.pettyBalance).toLocaleString()}` : "—"}`}/>
      </div>

      {/* Filters */}
      <Card><CardContent className="p-4 space-y-3">
        <div className="flex flex-col gap-3 md:flex-row">
          <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/><Input placeholder="Search description, #, ref, notes..." value={q} onChange={e=>setQ(e.target.value)} className="pl-9"/></div>
          <Button variant="outline" onClick={()=>{setQ(""); setBranchFilter("all"); setCatFilter("all"); setSupplierFilter("all"); setPayMethodFilter("all"); setApprovalFilter("all"); setPaymentStatusFilter("all"); setDateFrom(""); setDateTo(""); setAmountMin(""); setAmountMax(""); setPage(1);}}>Clear Filters</Button>
          <Button variant="outline" size="sm" onClick={()=>{
            const csv=toCsv([
              ["Expense #","Date","Category","Payee","Branch","Amount","Tax","Total","Payment","Approval","Payment Status","Created By"],
              ...data.map(e=>[e.expense_number ?? e.id.slice(0,8), e.expense_date, (e as any).expense_categories?.name ?? e.category, (e as any).suppliers?.name ?? e.supplier_id?.slice(0,6) ?? "", (e as any).branches?.name ?? e.branch_id.slice(0,6), e.amount, (e as any).tax_amount ?? 0, (e as any).total_amount ?? e.amount, e.payment_method, e.approval_status, e.payment_status, e.created_by?.slice(0,6) ?? ""]),
            ]);
            const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`expenses_${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(url);
          }}><Download className="h-4 w-4 mr-1"/>Export</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={branchFilter} onChange={e=>{setBranchFilter(e.target.value); setPage(1);}} className="w-[160px]"><option value="all">All Branches</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}</Select>
          <Select value={catFilter} onChange={e=>{setCatFilter(e.target.value); setPage(1);}} className="w-[160px]"><option value="all">All Categories</option>{categories.map(c=><option key={c.value??c.id} value={c.value??c.id}>{c.label ?? c.name} ({c.code ?? ""})</option>)}</Select>
          <Select value={supplierFilter} onChange={e=>{setSupplierFilter(e.target.value); setPage(1);}} className="w-[160px]"><option value="all">All Payees</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          <Select value={payMethodFilter} onChange={e=>{setPayMethodFilter(e.target.value); setPage(1);}} className="w-[150px]"><option value="all">All Methods</option><option value="CASH">Cash</option><option value="PETTY_CASH">Petty Cash</option><option value="BANK">Bank</option><option value="MOBILE_MONEY">Mobile Money</option><option value="CARD">Card</option><option value="OTHER">Other</option></Select>
          <Select value={approvalFilter} onChange={e=>{setApprovalFilter(e.target.value); setPage(1);}} className="w-[150px]"><option value="all">All Approval</option><option value="DRAFT">Draft</option><option value="PENDING_APPROVAL">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option><option value="CANCELLED">Cancelled</option><option value="REVERSED">Reversed</option></Select>
          <Select value={paymentStatusFilter} onChange={e=>{setPaymentStatusFilter(e.target.value); setPage(1);}} className="w-[140px]"><option value="all">All Pay Status</option><option value="UNPAID">Unpaid</option><option value="PAID">Paid</option><option value="PARTIALLY_PAID">Partial</option></Select>
          <Input type="date" value={dateFrom} onChange={e=>{setDateFrom(e.target.value); setPage(1);}} className="w-[150px]" placeholder="From"/>
          <Input type="date" value={dateTo} onChange={e=>{setDateTo(e.target.value); setPage(1);}} className="w-[150px]" placeholder="To"/>
          <Input type="number" placeholder="Min UGX" value={amountMin} onChange={e=>{setAmountMin(e.target.value); setPage(1);}} className="w-[120px]"/>
          <Input type="number" placeholder="Max UGX" value={amountMax} onChange={e=>{setAmountMax(e.target.value); setPage(1);}} className="w-[120px]"/>
          <Badge variant="outline" className="flex items-center gap-1"><Building2 className="h-3 w-3"/>{count} records</Badge>
        </div>
      </CardContent></Card>

      {/* List */}
      <Card><CardContent className="p-0">
        {loading ? <div className="p-6 space-y-3">{[...Array(5)].map((_,i)=><Skeleton key={i} className="h-12 w-full"/>)}</div>
        : mergedData.length===0 ? <EmptyState icon={Receipt} title="No expenses yet" description="Create an operating expense (Rent, Utilities, ...) — inventory purchases go via Purchases."/>
        : <>
          <div className="hidden lg:block overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Expense #</TableHead><TableHead>Date</TableHead><TableHead>Category</TableHead><TableHead>Payee</TableHead><TableHead>Branch</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Method</TableHead><TableHead>Approval</TableHead><TableHead>Payment</TableHead><TableHead>Created By</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
            {mergedData.map((e:any)=>(
              <TableRow key={e.id} className="hover:bg-muted/40">
                <TableCell className="font-mono text-xs cursor-pointer underline" onClick={()=>openDetail(e)}>{e.expense_number ?? e.id.slice(0,8)}</TableCell>
                <TableCell className="text-xs">{new Date(e.expense_date).toLocaleDateString()}</TableCell>
                <TableCell><Badge variant="secondary" className="text-xs">{(e as any).expense_categories?.name ?? e.category}</Badge></TableCell>
                <TableCell className="text-xs">{(e as any).suppliers?.name ?? (e.supplier_id ? e.supplier_id.slice(0,6): "—")}</TableCell>
                <TableCell className="text-xs">{(e as any).branches?.name ?? e.branch_id.slice(0,6)}</TableCell>
                <TableCell className="text-right text-sm">UGX {Number((e as any).total_amount ?? e.amount).toLocaleString()}</TableCell>
                <TableCell><Badge variant="outline" className="text-xs">{e.payment_method}</Badge></TableCell>
                <TableCell>{badgeApproval(e.approval_status ?? "DRAFT")}</TableCell>
                <TableCell>{badgePayment(e.payment_status ?? "UNPAID")}</TableCell>
                <TableCell className="text-xs">{e.created_by?.slice(0,6) ?? "—"}</TableCell>
                <TableCell className="text-right space-x-1">
                  <Button variant="ghost" size="icon" onClick={()=>openDetail(e)} title="View"><Eye className="h-4 w-4"/></Button>
                  {canCreate && ((e.approval_status==="DRAFT"||e.approval_status==="REJECTED") && !(e as any).pendingSync) && <Button variant="ghost" size="icon" onClick={()=>openEdit(e)} disabled={!!busy} title="Edit"><Edit className="h-4 w-4"/></Button>}
                  {canCreate && !(e as any).pendingSync && <Button variant="ghost" size="icon" onClick={()=>handleDuplicate(e.id)} disabled={!!busy} title="Duplicate"><Copy className="h-4 w-4"/></Button>}
                  {canCreate && ((e.approval_status==="DRAFT") && !(e as any).pendingSync) && <Button variant="ghost" size="icon" onClick={()=>handleAction(e.id,'submit')} disabled={!!busy} title="Submit"><FileText className="h-4 w-4"/></Button>}
                  {canCreate && ((e.approval_status==="REJECTED") && !(e as any).pendingSync) && <Button variant="ghost" size="icon" onClick={()=>handleAction(e.id,'reopen')} disabled={!!busy} title="Reopen"><RefreshCw className="h-4 w-4"/></Button>}
                  {canApprove && ((e.approval_status==="PENDING_APPROVAL") && !(e as any).pendingSync) && <Button variant="ghost" size="icon" onClick={()=>handleAction(e.id,'approve')} disabled={!!busy} title="Approve"><Receipt className="h-4 w-4"/></Button>}
                  {canPay && ((e.approval_status==="APPROVED" && e.payment_status==="UNPAID") && !(e as any).pendingSync) && <Button variant="ghost" size="icon" onClick={()=>openPay(e)} disabled={!!busy} title="Mark Paid"><CreditCard className="h-4 w-4"/></Button>}
                  {canVoid && !(e as any).pendingSync && (e.approval_status==="DRAFT"||e.approval_status==="REJECTED") && <Button variant="ghost" size="icon" onClick={()=>handleDelete(e)} disabled={!!busy} title="Delete Draft"><Trash2 className="h-4 w-4"/></Button>}
                  {canVoid && (e.posting_status==="POSTED" && e.approval_status!=="REVERSED") && <Button variant="ghost" size="icon" onClick={()=>setShowReverse(e)} disabled={!!busy} title="Reverse"><Undo2 className="h-4 w-4"/></Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody></Table></div>
          <div className="lg:hidden p-3 grid gap-3">
            {mergedData.map((e:any)=>(
              <Card key={e.id} className="border cursor-pointer" onClick={()=>openDetail(e)}>
                <CardContent className="p-3 space-y-2">
                  <div className="flex justify-between items-start"><span className="font-mono text-xs">{e.expense_number ?? e.id.slice(0,8)} • {new Date(e.expense_date).toLocaleDateString()}</span>{badgeApproval(e.approval_status ?? "DRAFT")}</div>
                  <div className="text-sm font-medium truncate">{e.description}</div>
                  <div className="flex justify-between text-xs"><Badge variant="secondary">{(e as any).expense_categories?.name ?? e.category}</Badge><span className="font-bold">UGX {Number((e as any).total_amount ?? e.amount).toLocaleString()}</span></div>
                  <div className="flex justify-between text-xs text-muted-foreground"><span>{(e as any).suppliers?.name ?? "—"} • {(e as any).branches?.name ?? e.branch_id.slice(0,6)}</span>{badgePayment(e.payment_status ?? "UNPAID")}</div>
                  <div className="flex gap-2" onClick={ev=>ev.stopPropagation()}>
                    <Button size="sm" variant="outline" className="flex-1" onClick={()=>openDetail(e)}><Eye className="h-4 w-4 mr-1"/>View</Button>
                    {(e.approval_status==="DRAFT" && !(e as any).pendingSync) && <Button size="sm" variant="outline" onClick={()=>handleAction(e.id,'submit')}>Submit</Button>}
                    {(e.approval_status==="PENDING_APPROVAL" && !(e as any).pendingSync) && <Button size="sm" onClick={()=>handleAction(e.id,'approve')}>Approve</Button>}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="flex items-center justify-between p-3 border-t">
            <span className="text-xs text-muted-foreground">Page {page} of {totalPages} • {count} total{pendingExpenses.length>0 ? ` • ${pendingExpenses.length} pending sync` : ''} • Operating Expenses feed P&L: Net = Gross - Expenses</span>
            <div className="flex gap-2"><Button variant="outline" size="sm" disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Prev</Button><Button variant="outline" size="sm" disabled={page>=totalPages} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
          </div>
        </>}
      </CardContent></Card>
      <p className="text-xs text-muted-foreground">* Petty cash: FUND → EXPENSE → Cash count → Variance → Audit. Inventory purchases → Purchasing/GRN/Inventory/Supplier Payable — not Expenses.</p>

      {/* CREATE */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-card">
          <DialogHeader><DialogTitle>New Expense — Guided Workflow</DialogTitle><DialogDescription>Step 1 Basic → Step 2 Financial (Tax lines) → Step 3 Payment → Step 4 Evidence • Server-generated EXP- number • Idempotent • Branch-scoped</DialogDescription></DialogHeader>
          <Tabs value={createTab} onValueChange={setCreateTab}>
            <TabsList className="flex flex-wrap h-auto">
              <TabsTrigger value="basic">1. Basic</TabsTrigger>
              <TabsTrigger value="financial">2. Financial (Optional)</TabsTrigger>
              <TabsTrigger value="payment">3. Payment (Optional)</TabsTrigger>
              <TabsTrigger value="evidence">4. Receipt (Optional)</TabsTrigger>
            </TabsList>
            <TabsContent value="basic" className="mt-4 space-y-4">
                <div className="space-y-3">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div><Label>Branch *</Label><Select value={form.branch_id} onChange={e=>setForm({...form, branch_id:e.target.value})}><option value="">Select branch</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}</Select></div>
                    <div><Label>Expense Type / Category *</Label><Select value={form.category_id} onChange={e=>setForm({...form, category_id:e.target.value})}><option value="">Select category</option>{categories.map(c=><option key={c.value??c.id} value={c.value??c.id}>{c.label ?? c.name}{c.code ? ` (${c.code})` : ""}</option>)}</Select></div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div><Label>Recorded By</Label><Input value="You (current user)" disabled /><p className="text-[10px] text-muted-foreground">Captured automatically for audit.</p></div>
                    <div><Label>Expense Date *</Label><Input type="date" value={form.expense_date} onChange={e=>setForm({...form, expense_date:e.target.value})}/></div>
                  </div>
                  <div><Label>Description *</Label><Input value={form.description} onChange={e=>setForm({...form, description:e.target.value})} placeholder="What was this expense for?"/></div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div><Label>Amount (UGX) *</Label><Input type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form, amount:e.target.value})} placeholder="0.00"/></div>
                    <div><Label>Payee / Vendor (Optional)</Label><Select value={form.supplier_id} onChange={e=>setForm({...form, supplier_id:e.target.value})}><option value="">No payee / Walk-in</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}{s.phone ? ` — ${s.phone}` : ""}</option>)}</Select></div>
                  </div>
                  <p className="text-xs text-muted-foreground">Only the fields marked * are required. You can save now and add receipt/payment details later.</p>
                  <Button variant="outline" className="w-full" onClick={()=>setCreateTab("financial")}>Next: Optional Details</Button>
                </div>
            </TabsContent>
            <TabsContent value="financial" className="mt-4 space-y-4">
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">Optional. Use this only when you need tax, currency, or line-item breakdown.</p>
                  <div className="grid gap-4 md:grid-cols-3">
                    <div><Label>Amount * (UGX)</Label><Input type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form, amount:e.target.value})} placeholder="0.00"/></div>
                    <div><Label>Tax (UGX, Optional)</Label><Input type="number" min="0" step="0.01" value={form.tax_amount} onChange={e=>setForm({...form, tax_amount:e.target.value})}/></div>
                    <div className="flex flex-col justify-end"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.tax_inclusive} onChange={e=>setForm({...form, tax_inclusive:e.target.checked})}/> Tax inclusive</label></div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-3">
                    <div><Label>Currency (Optional)</Label><Select value={form.currency} onChange={e=>setForm({...form, currency:e.target.value})}><option value="UGX">UGX</option><option value="USD">USD</option><option value="KES">KES</option></Select></div>
                    <div><Label>Exchange Rate (Optional)</Label><Input type="number" min="0" step="0.000001" value={form.exchange_rate} onChange={e=>setForm({...form, exchange_rate:e.target.value})}/></div>
                    <div className="border rounded p-2 bg-muted/20 text-center"><div className="text-xs">Total</div><div className="font-bold">UGX {(form.tax_inclusive ? Number(form.amount||0) : Number(form.amount||0)+Number(form.tax_amount||0)).toLocaleString()}</div></div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between"><h4 className="font-medium">Line Items (Optional)</h4><Button variant="outline" size="sm" onClick={addLine}>Add Line</Button></div>
                    {form.lines.map((l:any,i:number)=>(
                      <div key={i} className="grid gap-2 md:grid-cols-12 items-end border rounded p-2">
                        <div className="md:col-span-4"><Label className="text-xs">Category</Label><Select value={l.category_id} onChange={e=>updateLine(i,{category_id:e.target.value})}><option value="">Same as header</option>{categories.map(c=><option key={c.value??c.id} value={c.value??c.id}>{c.label ?? c.name}</option>)}</Select></div>
                        <div className="md:col-span-3"><Label className="text-xs">Description</Label><Input value={l.description} onChange={e=>updateLine(i,{description:e.target.value})} placeholder="Optional line note"/></div>
                        <div className="md:col-span-2"><Label className="text-xs">Amount</Label><Input type="number" min="0.01" step="0.01" value={l.amount} onChange={e=>updateLine(i,{amount:Number(e.target.value)})}/></div>
                        <div className="md:col-span-2"><Label className="text-xs">Tax</Label><Input type="number" min="0" step="0.01" value={l.tax_amount} onChange={e=>updateLine(i,{tax_amount:Number(e.target.value)})}/></div>
                        <div className="md:col-span-1"><Button variant="ghost" size="icon" onClick={()=>removeLine(i)} title="Remove line"><Trash2 className="h-4 w-4"/></Button></div>
                      </div>
                    ))}
                    {form.lines.length>0 && <p className="text-xs text-muted-foreground">Lines total: UGX {form.lines.reduce((s:any,l:any)=>s+Number(l.amount)+Number(l.tax_amount??0),0).toLocaleString()} (must equal Total).</p>}
                  </div>
                  <div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={()=>setCreateTab("basic")}>Back</Button><Button className="flex-1" onClick={()=>setCreateTab("payment")}>Next: Payment (Optional)</Button></div>
                </div>
            </TabsContent>
            <TabsContent value="payment" className="mt-4 space-y-4">
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">Optional now. Needed when you mark the expense as paid (cash methods require an open cash session for the selected register).</p>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div><Label>Payment Method (Optional)</Label><Select value={form.payment_method} onChange={e=>setForm({...form, payment_method:e.target.value})}><option value="CASH">Cash</option><option value="PETTY_CASH">Petty Cash</option><option value="BANK">Bank</option><option value="MOBILE_MONEY">Mobile Money</option><option value="CARD">Card</option><option value="OTHER">Other</option></Select></div>
                    <div><Label>Payment Account / Register (Optional)</Label><Select value={form.payment_account_id} onChange={e=>setForm({...form, payment_account_id:e.target.value})}><option value="">Select account (optional)</option>{cashAccounts.map(a=><option key={a.id} value={a.id}>{a.name ?? a.code ?? a.id.slice(0,8)}</option>)}</Select></div>
                  </div>
                  <div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={()=>setCreateTab("financial")}>Back</Button><Button className="flex-1" onClick={()=>setCreateTab("evidence")}>Next: Receipt (Optional)</Button></div>
                </div>
            </TabsContent>
            <TabsContent value="evidence" className="mt-4 space-y-4">
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">Optional. Leave blank if you don’t have a receipt now — you can attach it later from the expense detail.</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div><Label>Receipt File Name (Optional)</Label><Input value={createAttachment.file_name} onChange={e=>setCreateAttachment({...createAttachment, file_name:e.target.value})} placeholder="receipt_001.pdf"/></div>
                    <div><Label>Document Type (Optional)</Label><Select value={createAttachment.document_type} onChange={e=>setCreateAttachment({...createAttachment, document_type:e.target.value})}><option value="RECEIPT">Receipt</option><option value="INVOICE">Invoice</option><option value="PHOTO">Photo</option><option value="PDF">PDF</option><option value="OTHER">Other</option></Select></div>
                  </div>
                  <div><Label>Receipt URL (Optional)</Label><Input value={createAttachment.file_url} onChange={e=>setCreateAttachment({...createAttachment, file_url:e.target.value})} placeholder="https://.../receipt.pdf"/></div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div><Label>Reference # (Optional)</Label><Input value={form.reference_number} onChange={e=>setForm({...form, reference_number:e.target.value})} placeholder="Invoice/receipt reference"/></div>
                    <div><Label>Notes (Optional)</Label><Input value={form.notes} onChange={e=>setForm({...form, notes:e.target.value})} placeholder="Additional notes"/></div>
                  </div>
                  <Button onClick={submitCreate} disabled={!!busy} className="w-full">{busy==="create" ? "Saving..." : "Save Expense (Draft)"} {isOnline?"":"(offline queued)"}</Button>
                  <p className="text-xs text-center text-muted-foreground">Saves as Draft. You can Submit/Approve/Pay later from the expense record.</p>
                </div>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* DETAIL */}
      <Dialog open={!!showDetail} onOpenChange={(o)=>!o && setShowDetail(null)}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto bg-card">
          <DialogHeader><DialogTitle>{detailData?.expense_number ?? showDetail?.id.slice(0,8)} — Detail</DialogTitle><DialogDescription>{detailData ? `${new Date(detailData.expense_date).toLocaleDateString()} • ${detailData.category} • ${detailData.branches?.name ?? ""} • ${detailData.approval_status}/${detailData.payment_status}` : ""}</DialogDescription></DialogHeader>
          {detailData ? (
            <div className="space-y-4">
              <Tabs value={detailTab} onValueChange={setDetailTab}>
                <TabsList className="flex flex-wrap h-auto">
                  {[
                    {id:"overview", label:"Overview", icon:FileText},
                    {id:"lines", label:"Lines", icon:DollarSign},
                    {id:"payment", label:"Payment", icon:CreditCard},
                    {id:"attachments", label:"Receipts", icon:Paperclip},
                    {id:"audit", label:"Audit", icon:History},
                  ].map(t=>(
                    <TabsTrigger key={t.id} value={t.id}><t.icon className="h-3 w-3 mr-1"/>{t.label}</TabsTrigger>
                  ))}
                </TabsList>
                <TabsContent value="overview" className="mt-4 space-y-3">
                    <div className="grid md:grid-cols-2 gap-4">
                      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Summary</CardTitle></CardHeader><CardContent className="text-sm space-y-2">
                        <div className="flex justify-between gap-3"><span className="text-muted-foreground">#</span><strong>{detailData.expense_number ?? showDetail?.expense_number ?? "—"}</strong></div>
                        <div className="flex justify-between gap-3"><span className="text-muted-foreground">Date</span><span>{detailData.expense_date ? new Date(detailData.expense_date).toLocaleDateString() : "—"}</span></div>
                        <div className="flex justify-between gap-3"><span className="text-muted-foreground">Branch</span><span>{detailData.branches?.name ?? showDetail?.branches?.name ?? "—"}{detailData.branches?.code ? ` (${detailData.branches.code})` : ""}</span></div>
                        <div className="flex justify-between gap-3"><span className="text-muted-foreground">Category</span><Badge variant="secondary">{detailData.expense_categories?.name ?? detailData.category ?? showDetail?.category ?? "—"}</Badge></div>
                        <div className="flex justify-between gap-3"><span className="text-muted-foreground">Payee</span>{(detailData.suppliers?.name ?? detailData.supplier_id) ? (detailData.supplier_id ? <a href={`/suppliers?id=${detailData.supplier_id}`} className="underline">{detailData.suppliers?.name ?? detailData.supplier_id.slice(0,8)}</a> : <span>{detailData.suppliers?.name}</span>) : <span>—</span>}</div>
                        <div className="flex justify-between gap-3"><span className="text-muted-foreground">Reference</span><span>{detailData.reference_number || "—"}</span></div>
                        <div className="space-y-1"><span className="text-muted-foreground">Description</span><p className="whitespace-pre-wrap break-words">{detailData.description || "—"}</p></div>
                        <div className="space-y-1"><span className="text-muted-foreground">Notes</span><p className="whitespace-pre-wrap break-words">{detailData.notes || "—"}</p></div>
                      </CardContent></Card>
                      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Financial</CardTitle></CardHeader><CardContent className="text-sm space-y-1">
                        <div className="flex justify-between"><span>Amount</span><span>UGX {Number(detailData.amount ?? 0).toLocaleString()}</span></div>
                        <div className="flex justify-between"><span>Tax</span><span>UGX {Number(detailData.tax_amount??0).toLocaleString()} {detailData.tax_inclusive?"(incl)":""}</span></div>
                        <div className="flex justify-between font-bold border-t pt-1"><span>Total</span><span>UGX {Number(detailData.total_amount??detailData.amount ?? 0).toLocaleString()} {detailData.currency ?? "UGX"}</span></div>
                        <div className="flex justify-between"><span>Approval</span>{badgeApproval(detailData.approval_status ?? "DRAFT")}</div>
                        <div className="flex justify-between"><span>Payment</span>{badgePayment(detailData.payment_status ?? "UNPAID")}</div>
                        <div className="flex justify-between"><span>Posting</span><Badge variant="outline">{detailData.posting_status ?? "UNPOSTED"}</Badge></div>
                        <p className="text-[10px] text-muted-foreground">Ledger: Debit {detailData.expense_categories?.name ?? detailData.category ?? "—"} Expense / Credit {detailData.payment_method ?? "—"} {detailData.tax_amount?` • Tax → Tax account`: ""}</p>
                      </CardContent></Card>
                      <Card className="md:col-span-2"><CardContent className="p-3 text-xs">Created: {detailData.created_by?.slice(0,8)} @ {new Date(detailData.created_at).toLocaleString()} • Submitted: {detailData.submitted_by?.slice(0,8) ?? "—"} • Approved: {detailData.approved_by?.slice(0,8) ?? "—"} • Paid: {detailData.paid_by?.slice(0,8) ?? "—"} • ReversalOf: {detailData.reversal_of ?? "—"} • Idempotency: {detailData.idempotency_key?.slice(0,8) ?? "—"}</CardContent></Card>
                      <div className="flex flex-wrap gap-2 md:col-span-2">
                        {canCreate && (detailData.approval_status==="DRAFT"||detailData.approval_status==="REJECTED") && !detailData.pendingSync && <Button size="sm" onClick={()=>openEdit(detailData)} disabled={!!busy}>Edit</Button>}
                        {canCreate && detailData.approval_status==="DRAFT" && !detailData.pendingSync && <Button size="sm" onClick={()=>handleAction(detailData.id,'submit')} disabled={!!busy}>Submit</Button>}
                        {canCreate && detailData.approval_status==="REJECTED" && !detailData.pendingSync && <Button size="sm" onClick={()=>handleAction(detailData.id,'reopen')} disabled={!!busy}>Reopen</Button>}
                        {canApprove && detailData.approval_status==="PENDING_APPROVAL" && !detailData.pendingSync && <><Button size="sm" onClick={()=>handleAction(detailData.id,'approve')} disabled={!!busy}>Approve</Button><Button size="sm" variant="outline" onClick={()=>setShowReject(detailData)} disabled={!!busy}>Reject</Button></>}
                        {canPay && detailData.approval_status==="APPROVED" && detailData.payment_status==="UNPAID" && !detailData.pendingSync && <Button size="sm" onClick={()=>openPay(detailData)} disabled={!!busy}>Mark Paid</Button>}
                        {canVoid && (detailData.approval_status==="DRAFT"||detailData.approval_status==="PENDING_APPROVAL") && !detailData.pendingSync && <Button size="sm" variant="destructive" onClick={()=>handleAction(detailData.id,'cancel')} disabled={!!busy}>Cancel</Button>}
                        {canVoid && (detailData.approval_status==="DRAFT"||detailData.approval_status==="REJECTED") && !detailData.pendingSync && <Button size="sm" variant="destructive" onClick={()=>handleDelete(detailData)} disabled={!!busy}><Trash2 className="h-4 w-4 mr-1"/>Delete</Button>}
                        {canVoid && detailData.posting_status==="POSTED" && detailData.approval_status!=="REVERSED" && <Button size="sm" variant="destructive" onClick={()=>setShowReverse(detailData)} disabled={!!busy}><Undo2 className="h-4 w-4 mr-1"/>Reverse</Button>}
                        {canCreate && !detailData.pendingSync && <Button size="sm" variant="outline" onClick={()=>handleDuplicate(detailData.id)} disabled={!!busy}><Copy className="h-4 w-4 mr-1"/>Duplicate</Button>}
                        <Button size="sm" variant="outline" onClick={handlePrint}><Printer className="h-4 w-4 mr-1"/>Print</Button>
                        <Button size="sm" variant="outline" onClick={()=>{
                          const csv=toCsv([["Expense #","Date","Category","Amount","Tax","Total"],[detailData.expense_number,detailData.expense_date,detailData.category,detailData.amount,detailData.tax_amount??0,detailData.total_amount??detailData.amount]]);
                          const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`expense_${detailData.expense_number}.csv`; a.click(); URL.revokeObjectURL(url);
                        }}><Download className="h-4 w-4 mr-1"/>Export</Button>
                        {detailData.supplier_id && <Button size="sm" variant="outline" onClick={()=> window.open(`/suppliers?id=${detailData.supplier_id}`,"_blank")}><Users className="h-4 w-4 mr-1"/>View Payee</Button>}
                        <Button size="sm" variant="outline" onClick={()=> window.open(`/branches`,"_blank")}><Building2 className="h-4 w-4 mr-1"/>View Branch</Button>
                      </div>
                    </div>
                </TabsContent>
                <TabsContent value="lines" className="mt-4 space-y-3">
                    <div className="space-y-3">
                      {(detailData.lines ?? []).length===0 ? <p className="text-sm text-muted-foreground">Single-line expense — no breakdown. For multi-line, total = sum(lines).</p> :
                        <Table><TableHeader><TableRow><TableHead>Category</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Tax</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader><TableBody>
                          {(detailData.lines ?? []).map((l:any)=><TableRow key={l.id}><TableCell className="text-xs">{l.category_id?.slice(0,6) ?? "—"}</TableCell><TableCell className="text-xs">{l.description ?? "—"}</TableCell><TableCell className="text-right">UGX {Number(l.amount).toLocaleString()}</TableCell><TableCell className="text-right">UGX {Number(l.tax_amount??0).toLocaleString()}</TableCell><TableCell className="text-right font-bold">UGX {Number(l.total_amount).toLocaleString()}</TableCell></TableRow>)}
                        </TableBody></Table>
                      }
                      <p className="text-xs text-muted-foreground">Validation ensures sum(lines) = total.</p>
                    </div>
                </TabsContent>
                <TabsContent value="payment" className="mt-4 space-y-3">
                    <div className="space-y-3">
                      <Card><CardContent className="p-3 text-sm space-y-1">
                        <div className="flex justify-between"><span>Method</span><Badge variant="outline">{detailData.payment_method}</Badge></div>
                        <div className="flex justify-between"><span>Account</span><span>{detailData.payment_account_id?.slice(0,8) ?? "—"} <a href="/cash" className="underline text-xs ml-1">View Account</a></span></div>
                        <div className="flex justify-between"><span>Status</span>{badgePayment(detailData.payment_status)}</div>
                        <div className="flex justify-between"><span>Date</span><span>{detailData.payment_date ? new Date(detailData.payment_date).toLocaleDateString() : "—"}</span></div>
                        <div className="flex justify-between"><span>Paid By</span><span>{detailData.paid_by?.slice(0,8) ?? "—"}</span></div>
                        <p className="text-xs text-muted-foreground">Payment creates: financial transaction + account balance + ledger entry + history + payment record (idempotent).</p>
                      </CardContent></Card>
                    </div>
                </TabsContent>
                <TabsContent value="attachments" className="mt-4 space-y-3">
                    <div className="space-y-3">
                      {(detailData.attachments ?? []).length===0 ? <p className="text-sm text-muted-foreground">No receipts attached.</p> :
                        <Table><TableHeader><TableRow><TableHead>File</TableHead><TableHead>Type</TableHead><TableHead>Link</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
                          {(detailData.attachments ?? []).map((a:any)=><TableRow key={a.id}><TableCell className="text-xs">{a.file_name}</TableCell><TableCell><Badge variant="outline">{a.document_type}</Badge></TableCell><TableCell>{isHttpUrl(a.file_url) ? <a href={a.file_url} target="_blank" rel="noreferrer" className="underline text-xs">View</a> : <span className="text-xs text-muted-foreground">Invalid URL</span>}</TableCell><TableCell className="text-right">{canCreate && <Button size="sm" variant="ghost" disabled={!!busy} onClick={async()=>{
                            if(!confirm("Remove attachment? Not allowed if posted.")) return;
                            if(!isOnline) return alert("Attachments need a connection — retry when online.");
                            setBusy("detach");
                            try{
                              const r=await fetch(`/api/expenses?attachment_id=${a.id}`,{method:"DELETE"});
                              const j=await r.json().catch(()=>({})); if(!r.ok) alert(j.error || "Failed to remove attachment."); else { await reloadExpenses(); await openDetail(detailData); }
                            }finally{ setBusy(null); }
                          }}><Trash2 className="h-4 w-4"/></Button>}</TableCell></TableRow>)}
                        </TableBody></Table>
                      }
                      <Card><CardContent className="p-3 space-y-2">
                        <h4 className="font-medium text-sm">Attach Receipt / Invoice</h4>
                        <div className="grid md:grid-cols-2 gap-2">
                          <div><Label>File Name</Label><Input value={attachForm.file_name} onChange={e=>setAttachForm({...attachForm, file_name:e.target.value})} placeholder="receipt_001.pdf"/></div>
                          <div><Label>Type</Label><Select value={attachForm.document_type} onChange={e=>setAttachForm({...attachForm, document_type:e.target.value})}><option value="RECEIPT">Receipt</option><option value="INVOICE">Invoice</option><option value="PHOTO">Photo</option><option value="PDF">PDF</option><option value="OTHER">Other</option></Select></div>
                        </div>
                        <div><Label>File URL</Label><Input value={attachForm.file_url} onChange={e=>setAttachForm({...attachForm, file_url:e.target.value})} placeholder="https://.../receipt.pdf"/></div>
                        <Button size="sm" onClick={handleAttach} disabled={!!busy || !canCreate}>{busy==="attach" ? "Attaching..." : <><Paperclip className="h-4 w-4 mr-1"/>Attach Receipt</>}</Button>
                        <p className="text-xs text-muted-foreground">Uses existing attachment system — supports receipt, invoice, image, PDF. Never silently deletes evidence from posted.</p>
                      </CardContent></Card>
                    </div>
                </TabsContent>
                <TabsContent value="audit" className="mt-4 space-y-3">
                    <div className="space-y-3">
                      {(detailData.approvals ?? []).length>0 && <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Approval History</CardTitle></CardHeader><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>Action</TableHead><TableHead>Actor</TableHead><TableHead>From→To</TableHead><TableHead>Date</TableHead></TableRow></TableHeader><TableBody>
                        {(detailData.approvals ?? []).map((a:any)=><TableRow key={a.id}><TableCell className="text-xs">{a.action}</TableCell><TableCell className="text-xs">{a.actor_id?.slice(0,6)}</TableCell><TableCell className="text-xs">{a.previous_status}→{a.new_status} {a.reason ? `(${a.reason})`:""}</TableCell><TableCell className="text-xs">{new Date(a.created_at).toLocaleString()}</TableCell></TableRow>)}
                      </TableBody></Table></CardContent></Card>}
                      {(detailData.audit ?? []).length===0 ? <p className="text-sm text-muted-foreground">No audit logs yet.</p> :
                        <Table><TableHeader><TableRow><TableHead>Action</TableHead><TableHead>User</TableHead><TableHead>Date</TableHead><TableHead>Details</TableHead></TableRow></TableHeader><TableBody>
                          {(detailData.audit ?? []).map((l:any)=><TableRow key={l.id}><TableCell className="text-xs">{l.action}</TableCell><TableCell className="text-xs">{(l as any).user_id?.slice(0,6) ?? (l as any).created_by?.slice(0,6) ?? "—"}</TableCell><TableCell className="text-xs">{new Date(l.created_at).toLocaleString()}</TableCell><TableCell className="text-xs truncate max-w-[200px]">{JSON.stringify(l.new_values ?? l.old_values ?? "").slice(0,80)}</TableCell></TableRow>)}
                        </TableBody></Table>
                      }
                    </div>
                </TabsContent>
              </Tabs>
            </div>
          ) : <div className="p-6 space-y-3">{[...Array(3)].map((_,i)=><Skeleton key={i} className="h-12 w-full"/>)}</div>}
        </DialogContent>
      </Dialog>

      {/* EDIT */}
      <Dialog open={!!showEdit} onOpenChange={(o)=>!o && setShowEdit(null)}>
        <DialogContent className="max-w-lg bg-card">
          <DialogHeader><DialogTitle>Edit Draft Expense</DialogTitle><DialogDescription>Only Draft/Rejected editable — posted/paid locked</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div><Label>Description</Label><Input value={editForm.description ?? ""} onChange={e=>setEditForm({...editForm, description:e.target.value})}/></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Category</Label><Select value={editForm.category_id ?? ""} onChange={e=>setEditForm({...editForm, category_id:e.target.value})}><option value="">Keep current category</option>{categories.filter(c=>isUuid(c.value??c.id)).map(c=><option key={c.value??c.id} value={c.value??c.id}>{c.label ?? c.name}</option>)}</Select></div>
              <div><Label>Payee</Label><Select value={editForm.supplier_id ?? ""} onChange={e=>setEditForm({...editForm, supplier_id:e.target.value})}><option value="">No payee / Walk-in</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Amount</Label><Input type="number" value={editForm.amount ?? ""} onChange={e=>setEditForm({...editForm, amount:e.target.value})}/></div>
              <div><Label>Tax</Label><Input type="number" value={editForm.tax_amount ?? ""} onChange={e=>setEditForm({...editForm, tax_amount:e.target.value})}/></div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!editForm.tax_inclusive} onChange={e=>setEditForm({...editForm, tax_inclusive:e.target.checked})}/> Tax inclusive (amount includes tax)</label>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Expense Date</Label><Input type="date" value={editForm.expense_date ?? ""} onChange={e=>setEditForm({...editForm, expense_date:e.target.value})}/></div>
              <div><Label>Payment Method</Label><Select value={editForm.payment_method ?? "CASH"} onChange={e=>setEditForm({...editForm, payment_method:e.target.value})}><option value="CASH">Cash</option><option value="PETTY_CASH">Petty Cash</option><option value="BANK">Bank</option><option value="MOBILE_MONEY">Mobile Money</option><option value="CARD">Card</option><option value="OTHER">Other</option></Select></div>
            </div>
            <div><Label>Payment Account</Label><Select value={editForm.payment_account_id ?? ""} onChange={e=>setEditForm({...editForm, payment_account_id:e.target.value})}><option value="">No specific account</option>{cashAccounts.map(a=><option key={a.id} value={a.id}>{a.name ?? a.code ?? a.id.slice(0,8)}</option>)}</Select></div>
            <div><Label>Reference #</Label><Input value={editForm.reference_number ?? ""} onChange={e=>setEditForm({...editForm, reference_number:e.target.value})}/></div>
            <div><Label>Notes</Label><Textarea value={editForm.notes ?? ""} onChange={(e:any)=>setEditForm({...editForm, notes:e.target.value})}/></div>
            <Button onClick={handleEdit} disabled={!!busy} className="w-full">{busy==="edit" ? "Saving..." : "Save"}</Button>
            <Button variant="outline" className="w-full" onClick={()=>setShowEdit(null)}>Cancel</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* PAY */}
      <Dialog open={!!showPay} onOpenChange={(o)=>!o && setShowPay(null)}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader><DialogTitle>Pay Expense</DialogTitle><DialogDescription>Select the account that will fund this payment. Cash methods require an open cash session.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div><Label>Payment Method *</Label><Select value={payForm.payment_method} onChange={e=>setPayForm({...payForm, payment_method:e.target.value})}><option value="CASH">Cash</option><option value="PETTY_CASH">Petty Cash</option><option value="BANK">Bank</option><option value="MOBILE_MONEY">Mobile Money</option><option value="CARD">Card</option><option value="OTHER">Other</option></Select></div>
            <div><Label>Payment Account *</Label><Select value={payForm.payment_account_id} onChange={e=>setPayForm({...payForm, payment_account_id:e.target.value})}><option value="">Select account</option>{cashAccounts.map(a=><option key={a.id} value={a.id}>{a.name ?? a.code ?? a.id.slice(0,8)}</option>)}</Select></div>
            <p className="text-xs text-muted-foreground">This records the paying user/date and creates the cash movement or bank transaction plus ledger entry.</p>
            <Button disabled={!!busy || !isUuid(payForm.payment_account_id)} onClick={()=>handleAction(showPay!.id,'pay',{payment_account_id:payForm.payment_account_id, payment_method:payForm.payment_method})} className="w-full">{busy?.startsWith("action:") ? "Paying..." : "Confirm Payment"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* REJECT */}
      <Dialog open={!!showReject} onOpenChange={(o)=>!o && setShowReject(null)}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader><DialogTitle>Reject Expense</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Label>Rejection Reason *</Label><Textarea value={rejectReason} onChange={e=>setRejectReason(e.target.value)} placeholder="Reason..."/>
            <Button disabled={!rejectReason || !!busy} onClick={()=>handleAction(showReject!.id,'reject', {reason: rejectReason})} className="w-full">Reject</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* REVERSE */}
      <Dialog open={!!showReverse} onOpenChange={(o)=>!o && setShowReverse(null)}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader><DialogTitle>Reverse Expense — Controlled Reversal</DialogTitle><DialogDescription>Original preserved, reversal REV- linked. Requires reason.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <Label>Reason *</Label><Textarea value={reverseReason} onChange={e=>setReverseReason(e.target.value)} placeholder="Reason for reversal..."/>
            <Button disabled={!reverseReason || !!busy} variant="destructive" onClick={()=>handleAction(showReverse!.id,'reverse', {reversal_reason: reverseReason})} className="w-full">Reverse (REV- creates -UGX)</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
