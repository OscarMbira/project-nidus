/**
 * Policies & Compliance – Create / Edit
 * Route: /platform/governance/policies/create  |  /platform/governance/policies/:id/edit
 */
import { useState, useEffect } from 'react';
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { useNavigate, useParams } from 'react-router-dom';
import { Save, FileCheck, ArrowLeft } from 'lucide-react';
import { platformDb } from '@nidus/supabase';
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList';
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel';
import AuditCard from '@nidus/ui/AuditCard';
import AuditField from '@nidus/ui/AuditField';
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair';
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils';
import RegionalDateInput from '@nidus/ui/RegionalDateInput'

const inp = 'w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';
const lbl = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
const EMPTY = {policy_name:'',category:'',status:'draft',compliance_owner:'',review_date:'',description:'',requirements:'',notes:''};

function PoliciesComplianceFormBody() {
  const {id} = useParams(); const isEdit=Boolean(id);
  const navigate=useNavigate();
  const [form,setForm]=useState(EMPTY);
  const [record,setRecord]=useState(null);
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(null);
  const [loading,setLoading]=useState(isEdit);
  const [formTab,setFormTab]=useState('details');
  const [auditUserLabels,setAuditUserLabels]=useState({});

  useEffect(()=>{
    if(!isEdit) return;
    platformDb.from('policies_compliance').select('*').eq('id',id).maybeSingle().then(({data})=>{
      if(data) {
        setForm({policy_name:data.policy_name??'',category:data.category??'',status:data.status??'draft',compliance_owner:data.compliance_owner??'',review_date:data.review_date??'',description:data.description??'',requirements:data.requirements??'',notes:data.notes??''});
        setRecord(data);
      }
      setLoading(false);
    });
  },[id,isEdit]);

  useEffect(() => {
    if (formTab !== 'audit' || !record) return;
    (async () => {
      const labels = await resolveAuditUserLabels(platformDb, [record.created_by, record.updated_by]);
      setAuditUserLabels(labels);
    })();
  }, [formTab, record]);

  const set=f=>e=>setForm(p=>({...p,[f]:e.target.value}));

  const handleSave=async e=>{ e.preventDefault(); setSaving(true);
    try{
      const payload={...form,updated_at:new Date().toISOString()};
      if(isEdit){ await platformDb.from('policies_compliance').update(payload).eq('id',id); setSaved({operation:'Updated',id}); }
      else { const {data}=await platformDb.from('policies_compliance').insert({...payload,is_deleted:false,created_at:new Date().toISOString()}).select('id').single(); setSaved({operation:'Created',id:data?.id}); }
    } finally { setSaving(false); }
  };

  if(loading) return <div className="min-h-screen bg-white dark:bg-gray-900 flex items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"/></div>;

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 p-6 max-w-2xl">
      <button onClick={()=>navigate(-1)} className="flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-200 text-sm mb-5"><ArrowLeft size={15}/>Back</button>
      <div className="flex items-center gap-3 mb-6"><FileCheck size={22} className="text-blue-700 dark:text-blue-400"/><h1 className="text-2xl font-bold">{isEdit?'Edit':'New'} Policy</h1></div>
      {saved && <div className="mb-5 rounded-lg bg-green-100 dark:bg-green-900/50 border border-green-700 px-4 py-3 text-green-700 dark:text-green-300 text-sm">Policy <strong>{saved.id}</strong> {saved.operation.toLowerCase()} successfully.<button onClick={()=>navigate(-1)} className="ml-3 underline">Back to list</button></div>}
      <div className="mb-4"><DetailAuditTabList activeTab={formTab} onChange={setFormTab} /></div>
      {formTab === 'audit' ? (
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6">
          {!record ? (
            <p className="text-sm text-gray-600 dark:text-gray-400">Audit details appear after this policy is saved.</p>
          ) : (
            <AuditDetailsPanel description="Who created or changed this policy, and how it is classified.">
              <AuditCard title="Identity" description="How this policy is labelled and tracked.">
                <AuditField label="Policy name" value={record.policy_name} />
                <AuditField label="Status" value={humanizeAuditToken(record.status)} />
              </AuditCard>
              <AuditCard title="Classification" description="How this policy is categorised.">
                <AuditField label="Category" value={record.category} />
                <AuditField label="Compliance owner" value={record.compliance_owner} />
              </AuditCard>
              <AuditCard title="Record history" description="When this policy was created and last changed.">
                <AuditField label="Created by" value={record.created_by ? auditUserLabels[record.created_by] || null : null} />
                <AuditTimestampPair dateLabel="Created at" value={record.created_at} />
                <AuditField label="Updated by" value={record.updated_by ? auditUserLabels[record.updated_by] || null : null} />
                <AuditTimestampPair dateLabel="Last updated" value={record.updated_at} />
              </AuditCard>
            </AuditDetailsPanel>
          )}
        </div>
      ) : (
      <form onSubmit={handleSave} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 space-y-4">
        <div><FieldLabelWithHelp helpKey="public.policies_compliance.policy_name" className={lbl} required>Policy Name <span className="text-red-700 dark:text-red-400">*</span></FieldLabelWithHelp><input className={inp} value={form.policy_name} onChange={set('policy_name')} required/></div>
        <div className="grid grid-cols-2 gap-4">
          <div><FieldLabelWithHelp helpKey="public.policies_compliance.category" className={lbl}>Category</FieldLabelWithHelp><input className={inp} value={form.category} onChange={set('category')} placeholder="e.g. Security, HR, Finance"/></div>
          <div><FieldLabelWithHelp helpKey="public.policies_compliance.status" className={lbl}>Status</FieldLabelWithHelp><select className={inp} value={form.status} onChange={set('status')}>{['draft','active','archived'].map(s=><option key={s} value={s}>{s}</option>)}</select></div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><FieldLabelWithHelp helpKey="public.policies_compliance.compliance_owner" className={lbl} listOptions={false}>Compliance Owner</FieldLabelWithHelp><input className={inp} value={form.compliance_owner} onChange={set('compliance_owner')}/></div>
          <div><FieldLabelWithHelp helpKey="public.policies_compliance.review_date" className={lbl}>Review Date</FieldLabelWithHelp><RegionalDateInput eventStyle className={inp} value={form.review_date} onChange={set('review_date')}/></div>
        </div>
        <div><FieldLabelWithHelp helpKey="public.policies_compliance.description" className={lbl}>Description</FieldLabelWithHelp><textarea className={`${inp} h-20 resize-none`} value={form.description} onChange={set('description')}/></div>
        <div><FieldLabelWithHelp helpKey="public.policies_compliance.requirements" className={lbl}>Requirements</FieldLabelWithHelp><textarea className={`${inp} h-24 resize-none`} value={form.requirements} onChange={set('requirements')} placeholder="List compliance requirements…"/></div>
        <div><FieldLabelWithHelp helpKey="public.policies_compliance.notes" className={lbl}>Notes</FieldLabelWithHelp><textarea className={`${inp} h-20 resize-none`} value={form.notes} onChange={set('notes')}/></div>
        <div className="flex gap-3 pt-2">
          <button type="submit" disabled={saving} className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg text-sm font-medium"><Save size={15}/>{saving?'Saving…':isEdit?'Update':'Create'}</button>
          <button type="button" onClick={()=>navigate(-1)} className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:text-white text-sm">Cancel</button>
        </div>
      </form>
      )}
    </div>
  );
}

// v1345 slice 4: field help for this component (public.policies_compliance.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'policy_name', 'category', 'status', 'compliance_owner', 'review_date', 'description', 'requirements',
  'notes',
].map((name) => `public.policies_compliance.${name}`)

export default function PoliciesComplianceForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <PoliciesComplianceFormBody {...props} />
    </FieldHelpScope>
  )
}
