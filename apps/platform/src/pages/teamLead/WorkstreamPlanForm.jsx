/**
 * Workstream Plans – Create / Edit
 * Route: /platform/workstream-plans/create  |  /platform/workstream-plans/:id/edit
 */
import { useState, useEffect } from 'react';
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { useNavigate, useParams } from 'react-router-dom';
import { Save, GitBranch, ArrowLeft } from 'lucide-react';
import { platformDb } from '@nidus/supabase';
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList';
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel';
import AuditCard from '@nidus/ui/AuditCard';
import AuditField from '@nidus/ui/AuditField';
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair';
import { humanizeAuditToken, resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils';
import RegionalDateInput from '@nidus/ui/RegionalDateInput'

const inp='w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';
const lbl='block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
const EMPTY={workstream_name:'',lead_name:'',status:'draft',start_date:'',end_date:'',objectives:'',tasks_summary:'',notes:''};

function WorkstreamPlanFormBody() {
  const {id}=useParams(); const isEdit=Boolean(id); const navigate=useNavigate();
  const [form,setForm]=useState(EMPTY); const [saving,setSaving]=useState(false); const [saved,setSaved]=useState(null); const [loading,setLoading]=useState(isEdit);
  const [record,setRecord]=useState(null);
  const [formTab,setFormTab]=useState('details');
  const [auditUserLabels,setAuditUserLabels]=useState({});

  useEffect(()=>{
    if(!isEdit) return;
    platformDb.from('workstream_plans').select('*').eq('id',id).maybeSingle().then(({data})=>{
      if(data) {
        setForm({workstream_name:data.workstream_name??'',lead_name:data.lead_name??'',status:data.status??'draft',start_date:data.start_date??'',end_date:data.end_date??'',objectives:data.objectives??'',tasks_summary:data.tasks_summary??'',notes:data.notes??''});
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
      if(isEdit){ await platformDb.from('workstream_plans').update(payload).eq('id',id); setSaved({operation:'Updated',id}); }
      else{ const {data}=await platformDb.from('workstream_plans').insert({...payload,is_deleted:false,created_at:new Date().toISOString()}).select('id').single(); setSaved({operation:'Created',id:data?.id}); }
    } finally{setSaving(false);}
  };

  if(loading) return <div className="min-h-screen bg-white dark:bg-gray-900 flex items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"/></div>;

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 p-6 max-w-2xl">
      <button onClick={()=>navigate(-1)} className="flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-200 text-sm mb-5"><ArrowLeft size={15}/>Back</button>
      <div className="flex items-center gap-3 mb-6"><GitBranch size={22} className="text-blue-700 dark:text-blue-400"/><h1 className="text-2xl font-bold">{isEdit?'Edit':'New'} Workstream Plan</h1></div>
      {saved&&<div className="mb-5 rounded-lg bg-green-100 dark:bg-green-900/50 border border-green-700 px-4 py-3 text-green-700 dark:text-green-300 text-sm">Workstream <strong>{saved.id}</strong> {saved.operation.toLowerCase()} successfully.<button onClick={()=>navigate(-1)} className="ml-3 underline">Back to list</button></div>}
      <div className="mb-4"><DetailAuditTabList activeTab={formTab} onChange={setFormTab} /></div>
      {formTab === 'audit' ? (
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6">
          {!record ? (
            <p className="text-sm text-gray-600 dark:text-gray-400">Audit details appear after this workstream plan is saved.</p>
          ) : (
            <AuditDetailsPanel description="Who created or changed this workstream plan, and how it is classified.">
              <AuditCard title="Identity" description="How this workstream is labelled and tracked.">
                <AuditField label="Name" value={record.workstream_name} />
                <AuditField label="Status" value={humanizeAuditToken(record.status)} />
              </AuditCard>
              <AuditCard title="Classification" description="Who leads this workstream.">
                <AuditField label="Lead" value={record.lead_name} />
              </AuditCard>
              <AuditCard title="Record history" description="When this workstream plan was created and last changed.">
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
        <div><FieldLabelWithHelp helpKey="public.workstream_plans.workstream_name" className={lbl} required>Workstream Name <span className="text-red-700 dark:text-red-400">*</span></FieldLabelWithHelp><input className={inp} value={form.workstream_name} onChange={set('workstream_name')} required/></div>
        <div className="grid grid-cols-2 gap-4">
          <div><FieldLabelWithHelp helpKey="public.workstream_plans.lead_name" className={lbl}>Lead</FieldLabelWithHelp><input className={inp} value={form.lead_name} onChange={set('lead_name')}/></div>
          <div><FieldLabelWithHelp helpKey="public.workstream_plans.status" className={lbl}>Status</FieldLabelWithHelp><select className={inp} value={form.status} onChange={set('status')}>{['draft','active','on_hold','completed'].map(s=><option key={s} value={s}>{s}</option>)}</select></div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><FieldLabelWithHelp helpKey="public.workstream_plans.start_date" className={lbl}>Start Date</FieldLabelWithHelp><RegionalDateInput eventStyle className={inp} value={form.start_date} onChange={set('start_date')}/></div>
          <div><FieldLabelWithHelp helpKey="public.workstream_plans.end_date" className={lbl}>End Date</FieldLabelWithHelp><RegionalDateInput eventStyle className={inp} value={form.end_date} onChange={set('end_date')}/></div>
        </div>
        <div><FieldLabelWithHelp helpKey="public.workstream_plans.objectives" className={lbl}>Objectives</FieldLabelWithHelp><textarea className={`${inp} h-20 resize-none`} value={form.objectives} onChange={set('objectives')} placeholder="Key objectives for this workstream…"/></div>
        <div><FieldLabelWithHelp helpKey="public.workstream_plans.tasks_summary" className={lbl}>Tasks Summary</FieldLabelWithHelp><textarea className={`${inp} h-16 resize-none`} value={form.tasks_summary} onChange={set('tasks_summary')} placeholder="High-level task overview…"/></div>
        <div><FieldLabelWithHelp helpKey="public.workstream_plans.notes" className={lbl}>Notes</FieldLabelWithHelp><textarea className={`${inp} h-16 resize-none`} value={form.notes} onChange={set('notes')}/></div>
        <div className="flex gap-3 pt-2">
          <button type="submit" disabled={saving} className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg text-sm font-medium"><Save size={15}/>{saving?'Saving…':isEdit?'Update':'Create'}</button>
          <button type="button" onClick={()=>navigate(-1)} className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:text-white text-sm">Cancel</button>
        </div>
      </form>
      )}
    </div>
  );
}

// v1345 slice 4: field help for this component (public.workstream_plans.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'workstream_name', 'lead_name', 'status', 'start_date', 'end_date', 'objectives', 'tasks_summary',
  'notes',
].map((name) => `public.workstream_plans.${name}`)

export default function WorkstreamPlanForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <WorkstreamPlanFormBody {...props} />
    </FieldHelpScope>
  )
}
