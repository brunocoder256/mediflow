"use client";
import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-header";
import { PushNotificationsCard } from "@/components/push-notifications-card";
import { Building2, MapPin, Receipt, Save, Plus, Pencil, Trash2, Power, ChevronDown, ChevronUp, Settings2, KeyRound, ShieldCheck, Globe, ShoppingCart, Lock, Eye, EyeOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useCallback, useEffect, useState } from "react";
import { COUNTRIES, getCountry } from "@/lib/regions";
import { CountryFlag } from "@/components/ui/country-flag";
import { usePreferences } from "@/hooks/preferences-context";
import { DATE_FORMAT_OPTIONS, NUMBER_FORMAT_OPTIONS } from "@/lib/format";
import { TIMEZONE_OPTIONS } from "@/lib/preferences";
import { availableLanguages } from "@/lib/i18n/config";
import {
  hasPasscode,
  setPasscode,
  clearPasscode,
} from "@/lib/passcode";
import { createBrowserClient } from "@/lib/supabase/client";
import { cachedFetch } from "@/lib/offline/cached-fetch";
import { queueSettingsUpdate, queueBranchSave } from "@/lib/offline/sync";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { getActiveIdentity } from "@/lib/offline/identity";
import { CHECKOUT_WORKFLOWS, CHECKOUT_WORKFLOW_LABELS, normalizeCheckoutWorkflow, planAllowsSeparateCheckout, DEFAULT_CHECKOUT_WORKFLOW } from "@/lib/checkout-workflow";
import { planName } from "@/lib/plans";

type Branch = { id: string; name: string; code: string; phone?: string | null; address?: string | null; is_active: boolean };

export default function SettingsPage(){
  const identity = getActiveIdentity();
  const [loading,setLoading]=useState(true);
  const [data,setData]=useState<any>(null);
  const [saving,setSaving]=useState(false);
  const [canManageBranches,setCanManageBranches]=useState(false);
  const [canManageOrg,setCanManageOrg]=useState(false);
  const { toast }=useToast();
  const { isOnline }=useOnlineStatus();
  const { preferences, updatePreferences, refresh: refreshRegion }=usePreferences();
  const [prefForm,setPrefForm]=useState({language:"en",timezone:"",date_format:"",number_format:""});

  // Offline passcode management
  const [passcodeConfigured,setPasscodeConfigured]=useState(false);
  const [passcodeMode,setPasscodeMode]=useState<"none"|"set"|"change"|"remove">("none");
  const [pcCurrent,setPcCurrent]=useState("");
  const [pcNew,setPcNew]=useState("");
  const [pcConfirm,setPcConfirm]=useState("");
  const [pcBusy,setPcBusy]=useState(false);

  // Account password (self)
  const [pwCurrent,setPwCurrent]=useState("");
  const [pwNew,setPwNew]=useState("");
  const [pwConfirm,setPwConfirm]=useState("");
  const [pwBusy,setPwBusy]=useState(false);
  const [showPwCurrent,setShowPwCurrent]=useState(false);
  const [showPwNew,setShowPwNew]=useState(false);
  const [showPwConfirm,setShowPwConfirm]=useState(false);

  // Branch CRUD
  const [branchDlg,setBranchDlg]=useState<{ open:boolean; editing:Branch|null }>({open:false,editing:null});
  const [bForm,setBForm]=useState({name:"",code:"",phone:"",address:"",is_active:true});
  const [expanded,setExpanded]=useState<string|null>(null);
  const [bsForm,setBsForm]=useState<Record<string,{receipt_prefix:string;invoice_prefix:string;default_payment_method:string}>>({});

  const fetchData=useCallback(async()=>{
    setLoading(true);
    try{
      const j=await cachedFetch<any>("/api/settings");
      setData(j);
    }catch{
      toast({title:"Failed to load settings", description:"You're offline and no cached settings are available.", variant:"error"});
    }
    setLoading(false);
  },[toast]);

  const fetchCapabilities=useCallback(async()=>{
    try{
      const j=await cachedFetch<{permissions?:string[]}>("/api/me");
      if(Array.isArray(j.permissions) && j.permissions.includes("settings.manage_branches")) setCanManageBranches(true);
      if(Array.isArray(j.permissions) && (j.permissions.includes("settings.manage") || j.permissions.includes("users.manage"))) setCanManageOrg(true);
    }catch{/* non-blocking */}
  },[]);

  useEffect(()=>{ fetchData(); fetchCapabilities(); },[fetchData,fetchCapabilities]);

  useEffect(()=>{ setPasscodeConfigured(hasPasscode(identity)); },[identity?.auth_user_id,identity?.organization_id,identity?.user_id]);

  useEffect(()=>{
    setPrefForm({
      language: preferences.language || "en",
      timezone: preferences.timezone ?? "",
      date_format: preferences.date_format ?? "",
      number_format: preferences.number_format ?? "",
    });
  },[preferences]);

  const savePreferences=async()=>{
    setSaving(true);
    const ok=await updatePreferences({
      language: prefForm.language,
      timezone: prefForm.timezone || null,
      date_format: prefForm.date_format || null,
      number_format: prefForm.number_format || null,
    });
    setSaving(false);
    if(ok) toast({title:"Preferences saved", description:"Your personal display settings were updated."});
    else toast({title:"Couldn't save preferences", description:"Your changes apply on this device and will retry when online.", variant:"error"});
  };

  const savePasscode=async()=>{
    if(passcodeMode==="remove"){
      clearPasscode(identity);
      setPasscodeConfigured(false);
      setPasscodeMode("none");
      setPcCurrent(""); setPcNew(""); setPcConfirm("");
      toast({title:"Passcode removed"});
      return;
    }
    const code=passcodeMode==="change" ? pcNew : pcCurrent;
    if(!/^\d{4}$/.test(code)){
      toast({title:"Passcode must be exactly 4 digits",variant:"error"});
      return;
    }
    if(passcodeMode==="change" && pcNew!==pcConfirm){
      toast({title:"New passcodes don't match",variant:"error"});
      return;
    }
    setPcBusy(true);
    const email=identity?.email || data?.user?.email || "";
    const res=await setPasscode(email, undefined, code, identity);
    setPcBusy(false);
    if(!res.ok){ toast({title:"Couldn't save passcode",description:res.error,variant:"error"}); return; }
    setPasscodeConfigured(true);
    setPasscodeMode("none");
    setPcCurrent(""); setPcNew(""); setPcConfirm("");
    toast({title:passcodeMode==="change"?"Passcode updated":"Passcode set",description:"You can now sign in offline with this passcode."});
  };

  const openSet=()=>{ setPcCurrent(""); setPcNew(""); setPcConfirm(""); setPasscodeMode("set"); };
  const openChange=()=>{ setPcCurrent(""); setPcNew(""); setPcConfirm(""); setPasscodeMode("change"); };
  const openRemove=()=>{ setPcCurrent(""); setPcNew(""); setPcConfirm(""); setPasscodeMode("remove"); };

  const changePassword=async()=>{
    if(!pwCurrent || !pwNew || !pwConfirm){
      toast({title:"Fill in all password fields", variant:"error"});
      return;
    }
    if(pwNew.length < 8 || !/[a-z]/.test(pwNew) || !/[A-Z]/.test(pwNew) || !/[0-9]/.test(pwNew)){
      toast({title:"Password must be at least 8 characters and include upper, lower case letters and a number", variant:"error"});
      return;
    }
    if(pwNew!==pwConfirm){
      toast({title:"New passwords do not match", variant:"error"});
      return;
    }
    if(!isOnline){
      toast({title:"You're offline", description:"Connect to the internet to change your password.", variant:"error"});
      return;
    }
    setPwBusy(true);
    try{
      const supabase=createBrowserClient();
      const { data: { user } } = await supabase.auth.getUser();
      const email=user?.email || identity?.email;
      if(!email){
        toast({title:"Could not verify your account", variant:"error"});
        return;
      }
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: pwCurrent });
      if(signInError){
        toast({title:"Current password is incorrect", variant:"error"});
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: pwNew });
      if(error){
        toast({title:"Could not change password", description:error.message, variant:"error"});
        return;
      }
      setPwCurrent(""); setPwNew(""); setPwConfirm("");
      toast({title:"Password changed", description:"Your account password has been updated."});
    } finally {
      setPwBusy(false);
    }
  };

  const saveOrg=async()=>{
    setSaving(true);
    try{
      if(!isOnline){
        await queueSettingsUpdate({organization: data.organization});
        toast({title:"Saved offline", description:"Will sync to the server when back online."});
        void refreshRegion();
        return;
      }
      const r=await fetch("/api/settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({organization: data.organization})});
      const j=await r.json();
      if(!r.ok) toast({title:"Save failed", description: j.error, variant:"error"});
      else { toast({title:"Saved"}); void refreshRegion(); }
    }catch{ /* handled by isOnline guard */ }finally{ setSaving(false); }
  };
  const saveOrgSettings=async()=>{
    setSaving(true);
    try{
      if(!isOnline){
        await queueSettingsUpdate({organization_settings: data.organization_settings});
        toast({title:"Receipt & tax saved offline", description:"Will sync when back online."});
        return;
      }
      const r=await fetch("/api/settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({organization_settings: data.organization_settings})});
      const j=await r.json();
      if(!r.ok){ toast({title:"Save failed", description: j.error, variant:"error"}); } else toast({title:"Receipt & tax saved"});
    }finally{ setSaving(false); }
  };

  const saveCheckoutWorkflow=async()=>{
    const workflow=normalizeCheckoutWorkflow(data?.organization_settings?.checkout_workflow);
    if(!planAllowsSeparateCheckout(data?.organization?.plan_tier) && workflow!==DEFAULT_CHECKOUT_WORKFLOW){
      toast({title:"Plan upgrade required", description:"Separate salesperson/cashier checkout is available on the Pharmacy and Enterprise plans only.", variant:"error"});
      return;
    }
    setSaving(true);
    const body={organization_settings:{ checkout_workflow: workflow }};
    try{
      if(!isOnline){
        await queueSettingsUpdate(body as any);
        toast({title:"Checkout workflow saved offline", description:"Will sync when back online."});
        return;
      }
      const r=await fetch("/api/settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const j=await r.json();
      if(!r.ok){ toast({title:"Save failed", description: j.error, variant:"error"}); return; }
      toast({title:"Checkout workflow saved"});
    }finally{ setSaving(false); }
  };

  const openAdd=()=>{
    const tier = String(data?.organization?.plan_tier ?? "starter");
    const allowed = tier === "enterprise" || branches.length === 0;
    if (!allowed) {
      toast({
        title: "Enterprise plan required",
        description: `Your ${planName(tier)} plan includes one main branch. Upgrade to Enterprise to add multiple branches.`,
        variant: "error",
      });
      return;
    }
    setBForm({name:"",code:"",phone:"",address:"",is_active:true});
    setBranchDlg({open:true,editing:null});
  };
  const openEdit=(b:Branch)=>{ setBForm({name:b.name,code:b.code,phone:b.phone??"",address:b.address??"",is_active:b.is_active}); setBranchDlg({open:true,editing:b}); };

  const saveBranch=async()=>{
    setSaving(true);
    const editing=branchDlg.editing;
    const body=editing ? { id: editing.id, ...bForm } : { ...bForm };
    try{
      if(!isOnline){
        await queueBranchSave(body, editing?"update":"create");
        toast({title: editing?"Branch update queued":"Branch created offline", description:"Will sync when back online."});
        setBranchDlg({open:false,editing:null});
        return;
      }
      const r=await fetch("/api/branches",{method: editing?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const j=await r.json();
      if(!r.ok){ toast({title: editing?"Update failed":"Create failed", description: j.error, variant:"error"}); return; }
      toast({title: editing?"Branch updated":"Branch created"});
      setBranchDlg({open:false,editing:null});
      fetchData();
    }finally{ setSaving(false); }
  };

  const toggleActive=async(b:Branch)=>{
    if(!isOnline){
      await queueBranchSave({id:b.id,is_active:!b.is_active},"update");
      toast({title: `Branch ${b.is_active ? "deactivation" : "activation"} queued offline`});
      return;
    }
    const r=await fetch("/api/branches",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:b.id,is_active:!b.is_active})});
    const j=await r.json();
    if(!r.ok){ toast({title:"Update failed", description: j.error, variant:"error"}); return; }
    toast({title: (b.is_active?"Deactivated":"Activated")+" "+b.name});
    fetchData();
  };

  const deleteBranch=async(b:Branch)=>{
    if(!confirm(`Delete branch "${b.name}"? Branches with assigned users cannot be deleted.`)) return;
    if(!isOnline){
      await queueBranchSave({id:b.id},"delete");
      toast({title:"Branch deletion queued offline"});
      return;
    }
    const r=await fetch(`/api/branches?id=${b.id}`,{method:"DELETE"});
    const j=await r.json();
    if(!r.ok){ toast({title:"Delete failed", description: j.error, variant:"error"}); return; }
    toast({title:"Branch deleted"});
    fetchData();
  };

  const saveBranchSettings=async(b:Branch)=>{
    const s=bsForm[b.id]; if(!s) return;
    setSaving(true);
    try{
      if(!isOnline){
        await queueSettingsUpdate({branch_settings:[{branch_id:b.id,...s}]});
        toast({title:`Settings queued for ${b.name}`});
        setExpanded(null);
        return;
      }
      const r=await fetch("/api/settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({branch_settings:[{branch_id:b.id,...s}]})});
      const j=await r.json();
      if(!r.ok){ toast({title:"Save failed", description: j.error, variant:"error"}); return; }
      toast({title:`Settings saved for ${b.name}`});
      setExpanded(null);
      fetchData();
    }finally{ setSaving(false); }
  };

  const toggleExpand=(b:Branch)=>{
    if(expanded===b.id){ setExpanded(null); return; }
    const existing=(data?.branch_settings??[]).find((s:any)=>s.branch_id===b.id);
    setBsForm(prev=>({...prev,[b.id]:{receipt_prefix: existing?.receipt_prefix ?? "RCP", invoice_prefix: existing?.invoice_prefix ?? "INV", default_payment_method: existing?.default_payment_method ?? "CASH"}}));
    setExpanded(b.id);
  };

  if(loading) return <div className="space-y-6">{[...Array(3)].map((_,i)=><Card key={i}><CardHeader><Skeleton className="h-6 w-32"/></CardHeader><CardContent><Skeleton className="h-32 w-full"/></CardContent></Card>)}</div>;

  const branches:Branch[] = Array.isArray(data?.branches) ? data.branches : [];
  const planTier = String(data?.organization?.plan_tier ?? "starter");
  const canAddBranch = planTier === "enterprise" || branches.length === 0;

  const selectedRegion = getCountry(data?.organization?.country);
  const canApplySuggestions = Boolean(
    selectedRegion &&
    ((data?.organization?.currency && data.organization.currency !== selectedRegion.currency) ||
      (data?.organization?.timezone && data.organization.timezone !== selectedRegion.timezone))
  );
  const applySuggestions = () => {
    if(!selectedRegion) return;
    setData((d:any)=>({...d, organization:{...d.organization, currency:selectedRegion.currency, timezone:selectedRegion.timezone}}));
    toast({title:"Suggested defaults applied", description:"Review and save to persist."});
  };

  return (
    <div className="space-y-6">
      <PageHeader icon={Settings2} title="Settings" description="Organization, branches, tax, receipt — RLS isolated, audited"/>

      <Card>
        <CardHeader><div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><Building2 className="h-5 w-5 text-primary"/></div><div><CardTitle>Organization</CardTitle><CardDescription>{data?.organization?.name}</CardDescription></div></div></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><label className="text-sm font-medium">Name</label><Input value={data?.organization?.name ?? ""} onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, name:e.target.value}}))}/></div>
            <div className="space-y-2"><label className="text-sm font-medium">Registration</label><Input value={data?.organization?.registration_number ?? ""} onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, registration_number:e.target.value}}))}/></div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><label className="text-sm font-medium">Email</label><Input value={data?.organization?.email ?? ""} onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, email:e.target.value}}))}/></div>
            <div className="space-y-2"><label className="text-sm font-medium">Phone</label><Input value={data?.organization?.phone ?? ""} onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, phone:e.target.value}}))}/></div>
          </div>
          <div className="space-y-2"><label className="text-sm font-medium">Address</label><Input value={data?.organization?.address ?? ""} onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, address:e.target.value}}))}/></div>
          <div className="space-y-2">
            <label className="text-sm font-medium flex items-center gap-2">
              Country / Region
              <CountryFlag code={data?.organization?.country} className="h-4 w-6 rounded-[3px] shadow-sm ring-1 ring-black/10" />
            </label>
            <Select
              value={data?.organization?.country ?? ""}
              onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, country:e.target.value}}))}
            >
              <option value="">Not set</option>
              {COUNTRIES.map(c=>(
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </Select>
            <p className="text-xs text-muted-foreground">
              Shown as a flag in the topbar. Selecting a country never changes your operating currency or financial records automatically.
            </p>
            {selectedRegion && canApplySuggestions && (
              <p className="text-xs text-muted-foreground">
                Suggested for {selectedRegion.name}: {selectedRegion.currency} · {selectedRegion.timezone}.{" "}
                <button type="button" className="text-primary underline" onClick={applySuggestions}>
                  Apply suggested defaults
                </button>
              </p>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2"><label className="text-sm font-medium">Currency</label><Input value={data?.organization?.currency ?? "UGX"} disabled={!canManageOrg} onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, currency:e.target.value}}))}/></div>
            <div className="space-y-2"><label className="text-sm font-medium">Timezone</label><Input value={data?.organization?.timezone ?? "Africa/Kampala"} onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, timezone:e.target.value}}))}/></div>
            <div className="space-y-2"><label className="text-sm font-medium">Business locale</label><Input value={data?.organization?.locale ?? ""} placeholder="en-UG" onChange={e=>setData((d:any)=>({...d, organization:{...d.organization, locale:e.target.value}}))}/></div>
          </div>
          <p className="text-xs text-muted-foreground">Operating currency is used for all financial records and is never converted automatically. {canManageOrg ? "As an administrator you can change it." : "Only an organization administrator can change it."}</p>
          <Button onClick={saveOrg} disabled={saving}><Save className="h-4 w-4 mr-2"/>{saving?"Saving...":"Save Organization"}</Button>
        </CardContent>
      </Card>

      <PushNotificationsCard />

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><Globe className="h-5 w-5 text-primary"/></div>
            <div>
              <CardTitle>Language &amp; regional preferences</CardTitle>
              <CardDescription>Personal display preferences — these never change your organization&apos;s currency or financial records.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium">Interface language</label>
              <Select value={prefForm.language} onChange={e=>setPrefForm(f=>({...f,language:e.target.value}))}>
                {availableLanguages().map(l=>(<option key={l.code} value={l.code}>{l.nativeName}{l.name!==l.nativeName?` (${l.name})`:""}</option>))}
              </Select>
              <p className="text-xs text-muted-foreground">Additional languages are added as accurate translations become available; missing text falls back to English.</p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Time zone</label>
              <Select value={prefForm.timezone} onChange={e=>setPrefForm(f=>({...f,timezone:e.target.value}))}>
                {TIMEZONE_OPTIONS.map(o=>(<option key={o.value||"default"} value={o.value}>{o.label}</option>))}
              </Select>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium">Date format</label>
              <Select value={prefForm.date_format} onChange={e=>setPrefForm(f=>({...f,date_format:e.target.value}))}>
                <option value="">Use language default</option>
                {DATE_FORMAT_OPTIONS.map(o=>(<option key={o.id} value={o.id}>{o.label} ({o.sample})</option>))}
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Number format</label>
              <Select value={prefForm.number_format} onChange={e=>setPrefForm(f=>({...f,number_format:e.target.value}))}>
                <option value="">Use language default</option>
                {NUMBER_FORMAT_OPTIONS.map(o=>(<option key={o.id} value={o.id}>{o.label}</option>))}
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Personal preferences apply only to your account and work offline.</p>
          <Button onClick={savePreferences} disabled={saving}><Save className="h-4 w-4 mr-2"/>{saving?"Saving...":"Save preferences"}</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><KeyRound className="h-5 w-5 text-primary"/></div><div><CardTitle>Offline passcode</CardTitle><CardDescription>{passcodeConfigured?"Configured — sign in offline with a 4-digit passcode":"Not set — set a 4-digit passcode to keep working offline"}</CardDescription></div></div>
            {!passcodeConfigured && <Button className="shrink-0" onClick={openSet}><ShieldCheck className="h-4 w-4 mr-2"/>Set passcode</Button>}
          </div>
        </CardHeader>
        {passcodeConfigured && (
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={openChange}><Pencil className="h-4 w-4 mr-1"/>Change</Button>
            <Button variant="outline" size="sm" className="text-destructive" onClick={openRemove}><Trash2 className="h-4 w-4 mr-1"/>Remove</Button>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader><div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><Receipt className="h-5 w-5 text-primary"/></div><div><CardTitle>Receipt & Tax</CardTitle><CardDescription>EFRIS fields reserved — do not claim compliance</CardDescription></div></div></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2"><label className="text-sm font-medium">Receipt Header</label><Input value={data?.organization_settings?.receipt_header ?? ""} onChange={e=>setData((d:any)=>({...d, organization_settings:{...d.organization_settings, receipt_header:e.target.value}}))} placeholder="Thank you for shopping"/></div>
          <div className="space-y-2"><label className="text-sm font-medium">Receipt Footer</label><Input value={data?.organization_settings?.receipt_footer ?? ""} onChange={e=>setData((d:any)=>({...d, organization_settings:{...d.organization_settings, receipt_footer:e.target.value}}))} placeholder="Returns within 7 days"/></div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2"><label className="text-sm font-medium">Tax Rate %</label><Input type="number" value={data?.organization_settings?.default_tax_rate ?? 0} onChange={e=>setData((d:any)=>({...d, organization_settings:{...d.organization_settings, default_tax_rate: Number(e.target.value)}}))}/></div>
            <div className="space-y-2"><label className="text-sm font-medium">Low Stock Threshold</label><Input type="number" value={data?.organization_settings?.low_stock_threshold ?? 10} onChange={e=>setData((d:any)=>({...d, organization_settings:{...d.organization_settings, low_stock_threshold: Number(e.target.value)}}))}/></div>
            <div className="space-y-2"><label className="text-sm font-medium">Expiry Warning Days</label><Input type="number" value={data?.organization_settings?.expiry_warning_days ?? 30} onChange={e=>setData((d:any)=>({...d, organization_settings:{...d.organization_settings, expiry_warning_days: Number(e.target.value)}}))}/></div>
          </div>
          <p className="text-xs text-muted-foreground">Fiscal/EFRIS information pending integration — placeholders only.</p>
          <Button onClick={saveOrgSettings} disabled={saving}><Save className="h-4 w-4 mr-2"/>Save Receipt & Tax</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><ShoppingCart className="h-5 w-5 text-primary"/></div><div><CardTitle>Sales &amp; POS</CardTitle><CardDescription>How sales are completed at the point of sale</CardDescription></div></div></CardHeader>
        <CardContent className="space-y-4">
          {planAllowsSeparateCheckout(data?.organization?.plan_tier) ? (
            <>
              <div className="space-y-2">
                <label className="text-sm font-medium">Checkout workflow</label>
                <Select
                  value={normalizeCheckoutWorkflow(data?.organization_settings?.checkout_workflow)}
                  onChange={e=>setData((d:any)=>({...d, organization_settings:{...d.organization_settings, checkout_workflow:e.target.value}}))}
                >
                  {CHECKOUT_WORKFLOWS.map(w=>(<option key={w} value={w}>{CHECKOUT_WORKFLOW_LABELS[w].name}</option>))}
                </Select>
                <p className="text-xs text-muted-foreground">{CHECKOUT_WORKFLOW_LABELS[normalizeCheckoutWorkflow(data?.organization_settings?.checkout_workflow)].description}</p>
              </div>
              <Button onClick={saveCheckoutWorkflow} disabled={saving}><Save className="h-4 w-4 mr-2"/>Save Checkout Workflow</Button>
            </>
          ) : (
            <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
              <Lock className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground"/>
              <div>
                <p className="font-medium">Single-Person POS (current plan)</p>
                <p className="text-muted-foreground">Separate salesperson &amp; cashier checkout — with payment hand-off and optional handover confirmation — is available on the Pharmacy and Enterprise plans.</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2"><Lock className="h-4 w-4"/>Account password</CardTitle>
            <CardDescription>Change the password you use to sign in to your account.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 max-w-xl">
          <div className="space-y-1">
            <Label>Current password</Label>
            <div className="relative">
              <Input type={showPwCurrent ? "text" : "password"} value={pwCurrent} onChange={(e)=>setPwCurrent(e.target.value)} autoComplete="current-password" className="pr-10" />
              <button type="button" onClick={()=>setShowPwCurrent((v)=>!v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={showPwCurrent ? "Hide current password" : "Show current password"} title={showPwCurrent ? "Hide password" : "Show password"}>
                {showPwCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <Label>New password</Label>
            <div className="relative">
              <Input type={showPwNew ? "text" : "password"} value={pwNew} onChange={(e)=>setPwNew(e.target.value)} autoComplete="new-password" placeholder="Min 8 chars, upper/lower/number" className="pr-10" />
              <button type="button" onClick={()=>setShowPwNew((v)=>!v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={showPwNew ? "Hide new password" : "Show new password"} title={showPwNew ? "Hide password" : "Show password"}>
                {showPwNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <Label>Confirm new password</Label>
            <div className="relative">
              <Input type={showPwConfirm ? "text" : "password"} value={pwConfirm} onChange={(e)=>setPwConfirm(e.target.value)} autoComplete="new-password" className="pr-10" />
              <button type="button" onClick={()=>setShowPwConfirm((v)=>!v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={showPwConfirm ? "Hide confirm password" : "Show confirm password"} title={showPwConfirm ? "Hide password" : "Show password"}>
                {showPwConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <Button onClick={changePassword} disabled={pwBusy || !pwCurrent || !pwNew || !pwConfirm}>
            <KeyRound className="h-4 w-4 mr-2"/>{pwBusy?"Updating...":"Change password"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10"><MapPin className="h-5 w-5 text-primary"/></div><div><CardTitle>Branches</CardTitle><CardDescription>{branches.length} branch(es) A� active branches accept sales, purchases and transfers</CardDescription></div></div>
            {canManageBranches && (
              <Button onClick={openAdd} className="shrink-0" disabled={!canAddBranch} title={!canAddBranch ? "Upgrade to Enterprise to add multiple branches" : undefined}>
                <Plus className="h-4 w-4 mr-2"/>Add Branch
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {!canAddBranch && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Your <span className="font-medium">{planName(planTier)}</span> plan includes 1 main branch. To create multiple branches, upgrade to the <span className="font-medium">Enterprise</span> plan.
            </div>
          )}
          {branches.length===0 && <p className="text-sm text-muted-foreground py-4">No branches yet.</p>}
          {branches.map((b)=>(
            <div key={b.id} className="border rounded">
              <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-center justify-between p-3">
                <div>
                  <p className="font-medium">{b.name} <span className="text-xs text-muted-foreground">({b.code})</span></p>
                  <p className="text-xs text-muted-foreground">{b.address ?? "No address"} · {b.phone ?? "No phone"}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={b.is_active?"success":"secondary"}>{b.is_active?"active":"inactive"}</Badge>
                  <Button variant="ghost" size="sm" onClick={()=>toggleExpand(b)} className="gap-1">{expanded===b.id?<ChevronUp className="h-4 w-4"/>:<ChevronDown className="h-4 w-4"/>}Settings</Button>
                  {canManageBranches && <>
                    <Button variant="outline" size="sm" onClick={()=>openEdit(b)}><Pencil className="h-4 w-4 mr-1"/>Edit</Button>
                    <Button variant="outline" size="sm" onClick={()=>toggleActive(b)}><Power className="h-4 w-4 mr-1"/>{b.is_active?"Deactivate":"Activate"}</Button>
                    <Button variant="outline" size="sm" className="text-destructive" onClick={()=>deleteBranch(b)}><Trash2 className="h-4 w-4 mr-1"/>Delete</Button>
                  </>}
                </div>
              </div>
              {expanded===b.id && (
                <div className="border-t p-3 space-y-3">
                  <p className="text-xs font-medium text-muted-foreground">Branch receipt & payment defaults</p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-1"><Label className="text-xs">Receipt prefix</Label><Input value={bsForm[b.id]?.receipt_prefix ?? "RCP"} onChange={e=>setBsForm(p=>({...p,[b.id]:{...(p[b.id]??{receipt_prefix:"RCP",invoice_prefix:"INV",default_payment_method:"CASH"}),receipt_prefix:e.target.value}}))}/></div>
                    <div className="space-y-1"><Label className="text-xs">Invoice prefix</Label><Input value={bsForm[b.id]?.invoice_prefix ?? "INV"} onChange={e=>setBsForm(p=>({...p,[b.id]:{...(p[b.id]??{receipt_prefix:"RCP",invoice_prefix:"INV",default_payment_method:"CASH"}),invoice_prefix:e.target.value}}))}/></div>
                    <div className="space-y-1"><Label className="text-xs">Default payment method</Label>
                      <Select value={bsForm[b.id]?.default_payment_method ?? "CASH"} onChange={e=>setBsForm(p=>({...p,[b.id]:{...(p[b.id]??{receipt_prefix:"RCP",invoice_prefix:"INV",default_payment_method:"CASH"}),default_payment_method:e.target.value}}))}>
                        <option value="CASH">Cash</option>
                        <option value="MOBILE_MONEY">Mobile Money</option>
                        <option value="CARD">Card</option>
                        <option value="BANK">Bank</option>
                        <option value="OTHER">Other</option>
                      </Select>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={()=>saveBranchSettings(b)} disabled={saving}><Save className="h-4 w-4 mr-1"/>Save Branch Settings</Button>
                    <Button size="sm" variant="ghost" onClick={()=>setExpanded(null)}>Close</Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={branchDlg.open} onOpenChange={(o)=>setBranchDlg(d=>({...d,open:o}))}>
        <DialogContent>
          <DialogHeader><DialogTitle>{branchDlg.editing ? "Edit Branch" : "Add Branch"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Branch name *</Label><Input value={bForm.name} onChange={e=>setBForm(f=>({...f,name:e.target.value}))} placeholder="Downtown Pharmacy"/></div>
            <div className="space-y-1"><Label>Code</Label><Input value={bForm.code} onChange={e=>setBForm(f=>({...f,code:e.target.value}))} placeholder="DT1"/></div>
            <div className="space-y-1"><Label>Phone</Label><Input value={bForm.phone} onChange={e=>setBForm(f=>({...f,phone:e.target.value}))} placeholder="+256 700 000 000"/></div>
            <div className="space-y-1"><Label>Address</Label><Input value={bForm.address} onChange={e=>setBForm(f=>({...f,address:e.target.value}))} placeholder="Plot 1, Kampala Road"/></div>
            <Button onClick={saveBranch} disabled={saving||!bForm.name.trim()} className="w-full">{branchDlg.editing?"Save Changes":"Create Branch"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={passcodeMode!=="none"} onOpenChange={(o)=>{ if(!o) setPasscodeMode("none"); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {passcodeMode==="set" ? "Set offline passcode" : passcodeMode==="change" ? "Change offline passcode" : "Remove offline passcode"}
            </DialogTitle>
            <DialogDescription>
              {passcodeMode==="remove"
                ? "You will no longer be able to sign in when offline without an internet connection."
                : "Use 4 digits. You can sign in offline with it when there is no connection."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {passcodeMode!=="remove" && (
              <>
                <div className="space-y-1">
                  <Label>{passcodeMode==="change" ? "New passcode" : "Passcode"}</Label>
                  <Input
                    type="password" inputMode="numeric" maxLength={4}
                    placeholder="••••"
                    value={passcodeMode==="change"?pcNew:pcCurrent}
                    onChange={(e)=>passcodeMode==="change"?
                      setPcNew(e.target.value.replace(/\D/g,"").slice(0,4)):
                      setPcCurrent(e.target.value.replace(/\D/g,"").slice(0,4))}
                    className="text-center text-2xl tracking-[0.4em]"
                  />
                </div>
                {passcodeMode==="change" && (
                  <div className="space-y-1">
                    <Label>Confirm new passcode</Label>
                    <Input
                      type="password" inputMode="numeric" maxLength={4}
                      placeholder="••••"
                      value={pcConfirm}
                      onChange={(e)=>setPcConfirm(e.target.value.replace(/\D/g,"").slice(0,4))}
                      className="text-center text-2xl tracking-[0.4em]"
                    />
                  </div>
                )}
              </>
            )}
            <div className="flex items-center gap-2 pt-1">
              <Button variant="outline" className="flex-1" onClick={()=>setPasscodeMode("none")}>Cancel</Button>
              <Button className="flex-1" disabled={pcBusy} onClick={savePasscode}>
                {pcBusy?"Saving...":passcodeMode==="remove"?"Remove":passcodeMode==="change"?"Update passcode":"Set passcode"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}