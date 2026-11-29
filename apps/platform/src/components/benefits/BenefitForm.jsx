import { useState, useEffect } from 'react';
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { X, Save, Target, Calendar, ArrowLeft } from 'lucide-react';
import { saveBenefit } from '../../services/benefitsService';
import { platformDb } from '@nidus/supabase';
import { SmartAmountInput } from '@nidus/ui/SmartAmountInput';
import { HoldButton } from '../shared-app/HoldButton';
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList';
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel';
import AuditCard from '@nidus/ui/AuditCard';
import AuditField from '@nidus/ui/AuditField';
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair';
import { humanizeAuditToken } from '@nidus/shared/utils/auditDisplayUtils';
import SelectField from '@nidus/ui/SelectField';
import RegionalDateInput from '@nidus/ui/RegionalDateInput'

function byLabel(rows, labelKey) {
  return [...rows].sort((a, b) =>
    String(a[labelKey] || '').localeCompare(String(b[labelKey] || ''), undefined, { sensitivity: 'base' }),
  );
}

function membershipRows(rows, nestedKey) {
  const byId = new Map();
  for (const row of rows || []) {
    const item = row[nestedKey];
    if (!item?.id || item.is_deleted) continue;
    byId.set(item.id, item);
  }
  return [...byId.values()];
}

function BenefitFormBody({ benefit, onSave, onCancel, onHoldComplete, usePageLayout = false }) {
  const [formData, setFormData] = useState({
    benefit_code: '',
    benefit_name: '',
    benefit_description: '',
    portfolio_id: '',
    programme_id: '',
    project_id: '',
    benefit_category: 'financial',
    benefit_type: 'quantifiable',
    benefit_owner_user_id: '',
    measurement_unit: 'currency',
    baseline_value: null,
    target_value: null,
    current_value: null,
    realized_value: null,
    benefit_status: 'identified',
    expected_realization_date: '',
    actual_realization_date: '',
    tracking_frequency: 'monthly',
    estimated_value: null,
    realized_value_currency: null,
    value_currency: 'USD',
    attribution_percentage: 100,
    realization_probability: null,
    notes: '',
  });

  const [portfolios, setPortfolios] = useState([]);
  const [programmes, setProgrammes] = useState([]);
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadingLookup, setLoadingLookup] = useState(true);
  const [lookupError, setLookupError] = useState(null);
  const [formTab, setFormTab] = useState('details');

  useEffect(() => {
    if (benefit) {
      setFormData({
        benefit_code: benefit.benefit_code || '',
        benefit_name: benefit.benefit_name || '',
        benefit_description: benefit.benefit_description || '',
        portfolio_id: benefit.portfolio_id || '',
        programme_id: benefit.programme_id || '',
        project_id: benefit.project_id || '',
        benefit_category: benefit.benefit_category || 'financial',
        benefit_type: benefit.benefit_type || 'quantifiable',
        benefit_owner_user_id: benefit.benefit_owner_user_id || '',
        measurement_unit: benefit.measurement_unit || 'currency',
        baseline_value: benefit.baseline_value || null,
        target_value: benefit.target_value || null,
        current_value: benefit.current_value || null,
        realized_value: benefit.realized_value || null,
        benefit_status: benefit.benefit_status || 'identified',
        expected_realization_date: benefit.expected_realization_date || '',
        actual_realization_date: benefit.actual_realization_date || '',
        tracking_frequency: benefit.tracking_frequency || 'monthly',
        estimated_value: benefit.estimated_value || null,
        realized_value_currency: benefit.realized_value_currency || null,
        value_currency: benefit.value_currency || 'USD',
        attribution_percentage: benefit.attribution_percentage || 100,
        realization_probability: benefit.realization_probability || null,
        notes: benefit.notes || '',
      });
    }
    fetchLookupData();
  }, [benefit]);

  const fetchLookupData = async () => {
    setLoadingLookup(true);
    setLookupError(null);
    try {
      const { data: { user } } = await platformDb.auth.getUser();
      if (!user) throw new Error('Not signed in');
      const { data: userRow, error: userErr } = await platformDb
        .from('users')
        .select('id')
        .eq('auth_user_id', user.id)
        .maybeSingle();
      if (userErr) throw userErr;
      if (!userRow?.id) throw new Error('Could not resolve your user record');

      const [portfoliosRes, programmesRes, projectsRes, usersRes] = await Promise.all([
        platformDb
          .from('portfolio_memberships')
          .select('portfolio_id, portfolios:portfolio_id (id, portfolio_name, portfolio_code, is_deleted)')
          .eq('user_id', userRow.id)
          .eq('is_active', true)
          .eq('invitation_status', 'accepted'),
        platformDb
          .from('programme_memberships')
          .select('programme_id, programmes:programme_id (id, programme_name, programme_code, is_deleted)')
          .eq('user_id', userRow.id)
          .eq('is_active', true)
          .eq('invitation_status', 'accepted'),
        platformDb
          .from('project_memberships')
          .select('project_id, projects:project_id (id, project_name, project_code, is_deleted)')
          .eq('user_id', userRow.id)
          .eq('is_active', true)
          .or('invitation_status.eq.accepted,invitation_status.is.null'),
        platformDb.from('users').select('id, email, full_name').eq('is_deleted', false).order('full_name', { ascending: true }),
      ]);
      const err = portfoliosRes.error || programmesRes.error || projectsRes.error || usersRes.error;
      if (err) {
        setLookupError(err?.message || 'Failed to load form data');
        return;
      }
      setPortfolios(byLabel(membershipRows(portfoliosRes.data, 'portfolios'), 'portfolio_name'));
      setProgrammes(byLabel(membershipRows(programmesRes.data, 'programmes'), 'programme_name'));
      setProjects(byLabel(membershipRows(projectsRes.data, 'projects'), 'project_name'));
      if (usersRes.data) setUsers(usersRes.data);
    } catch (error) {
      console.error('Error fetching lookup data:', error);
      setLookupError(error?.message || 'Failed to load form data');
    } finally {
      setLoadingLookup(false);
    }
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : (type === 'number' ? (value ? parseFloat(value) : null) : value),
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);

    try {
      // Validate at least one context is selected
      if (!formData.portfolio_id && !formData.programme_id && !formData.project_id) {
        alert('Please select at least one context (Portfolio, Programme, or Project)');
        setSaving(false);
        return;
      }

      const submitData = {
        ...formData,
        portfolio_id: formData.portfolio_id || null,
        programme_id: formData.programme_id || null,
        project_id: formData.project_id || null,
        benefit_owner_user_id: formData.benefit_owner_user_id || null,
        baseline_value: formData.baseline_value ? parseFloat(formData.baseline_value) : null,
        target_value: formData.target_value ? parseFloat(formData.target_value) : null,
        current_value: formData.current_value ? parseFloat(formData.current_value) : null,
        realized_value: formData.realized_value ? parseFloat(formData.realized_value) : null,
        estimated_value: formData.estimated_value ? parseFloat(formData.estimated_value) : null,
        realized_value_currency: formData.realized_value_currency ? parseFloat(formData.realized_value_currency) : null,
        attribution_percentage: formData.attribution_percentage ? parseFloat(formData.attribution_percentage) : 100,
        realization_probability: formData.realization_probability ? parseFloat(formData.realization_probability) : null,
        expected_realization_date: formData.expected_realization_date || null,
        actual_realization_date: formData.actual_realization_date || null,
      };

      await saveBenefit(submitData, benefit?.id);
      onSave();
    } catch (error) {
      console.error('Error saving benefit:', error);
      alert('Error saving benefit: ' + error.message);
    } finally {
      setSaving(false);
    }
  };

  if (loadingLookup) {
    const loadingContent = (
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl p-8 text-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 dark:border-blue-400 mx-auto mb-4" />
        <p className="text-gray-600 dark:text-gray-300">Loading form...</p>
      </div>
    );
    if (usePageLayout) {
      return <div className="max-w-4xl mx-auto px-4 py-8">{loadingContent}</div>;
    }
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
        {loadingContent}
      </div>
    );
  }

  if (lookupError) {
    const errorContent = (
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl p-8 max-w-md">
        <p className="text-red-600 dark:text-red-400 mb-4">{lookupError}</p>
        <div className="flex gap-3">
          <button type="button" onClick={() => fetchLookupData()} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Retry</button>
          <button type="button" onClick={onCancel} className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg">Back</button>
        </div>
      </div>
    );
    if (usePageLayout) {
      return <div className="max-w-4xl mx-auto px-4 py-8">{errorContent}</div>;
    }
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
        {errorContent}
      </div>
    );
  }

  const formHeader = usePageLayout ? (
    <div className="mb-6">
      <button
        type="button"
        onClick={onCancel}
        className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>
      <div className="flex items-center gap-3">
        <Target className="h-6 w-6 text-blue-600 dark:text-blue-400" />
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
          {benefit ? 'Edit Benefit' : 'Create Benefit'}
        </h2>
      </div>
    </div>
  ) : (
    <div className="flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 p-6 z-10">
      <div className="flex items-center gap-3">
        <Target className="h-6 w-6 text-blue-600 dark:text-blue-400" />
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
          {benefit ? 'Edit Benefit' : 'Create Benefit'}
        </h2>
      </div>
      <button onClick={onCancel} className="text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
        <X className="h-6 w-6" />
      </button>
    </div>
  );

  const auditTabs = (
    <div className={usePageLayout ? '' : 'px-6 pt-4'}>
      <DetailAuditTabList
        activeTab={formTab}
        onChange={setFormTab}
        ariaLabel="Benefit sections"
        tabs={[
          { value: 'details', label: 'Details' },
          { value: 'benefit', label: 'Benefit Details' },
          { value: 'values', label: 'Values & Targets' },
          { value: 'audit', label: 'Audit details' },
        ]}
      />
    </div>
  );

  const auditPanel = (
    !benefit?.id ? (
      <p className="p-6 text-sm text-gray-500 dark:text-gray-400">Audit details appear after this benefit is saved.</p>
    ) : (
      <div className="p-6">
        <AuditDetailsPanel description="Who created or changed this benefit, and how it is classified.">
          <AuditCard title="Identity" description="How this benefit is labelled and tracked.">
            <AuditField label="Code" value={benefit.benefit_code} />
            <AuditField label="Name" value={formData.benefit_name || benefit.benefit_name} />
            <AuditField label="Status" value={humanizeAuditToken(benefit.benefit_status)} />
          </AuditCard>
          <AuditCard title="Classification" description="Where this benefit sits.">
            <AuditField label="Portfolio" value={portfolios.find((p) => p.id === (formData.portfolio_id || benefit.portfolio_id))?.portfolio_name} />
            <AuditField label="Programme" value={programmes.find((p) => p.id === (formData.programme_id || benefit.programme_id))?.programme_name} />
            <AuditField label="Project" value={projects.find((p) => p.id === (formData.project_id || benefit.project_id))?.project_name} />
            <AuditField label="Benefit owner" value={users.find((u) => u.id === (formData.benefit_owner_user_id || benefit.benefit_owner_user_id))?.full_name} />
          </AuditCard>
          <AuditCard title="Record history" description="When this benefit was created and last changed.">
            <AuditField label="Created by" value={users.find((u) => u.id === benefit.created_by)?.full_name} />
            <AuditTimestampPair dateLabel="Created at" value={benefit.created_at} />
            <AuditField label="Updated by" value={users.find((u) => u.id === benefit.updated_by)?.full_name} />
            <AuditTimestampPair dateLabel="Last updated" value={benefit.updated_at} />
          </AuditCard>
        </AuditDetailsPanel>
      </div>
    )
  );

  const formBody = (
        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <div className={formTab === 'details' ? 'space-y-6' : 'hidden'}>
          {/* Basic Information */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white border-b border-gray-200 dark:border-gray-700 pb-2">
              Basic Information
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <FieldLabelWithHelp helpKey="public.benefits.benefit_code" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Benefit Code *
                </FieldLabelWithHelp>
                <input
                  type="text"
                  name="benefit_code"
                  value={formData.benefit_code}
                  onChange={handleChange}
                  required
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="e.g., BEN-001"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.benefit_name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Benefit Name *
                </FieldLabelWithHelp>
                <input
                  type="text"
                  name="benefit_name"
                  value={formData.benefit_name}
                  onChange={handleChange}
                  required
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="e.g., Cost Reduction"
                />
              </div>

              <div className="md:col-span-2">
                <FieldLabelWithHelp helpKey="public.benefits.benefit_description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Description
                </FieldLabelWithHelp>
                <textarea
                  name="benefit_description"
                  value={formData.benefit_description}
                  onChange={handleChange}
                  rows={3}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="Describe the benefit..."
                />
              </div>
            </div>
          </div>

          {/* Context */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white border-b border-gray-200 dark:border-gray-700 pb-2">
              Context (Select at least one) *
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <FieldLabelWithHelp helpKey="public.benefits.portfolio_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Portfolio
                </FieldLabelWithHelp>
                <SelectField
                  id="portfolio_id"
                  name="portfolio_id"
                  value={formData.portfolio_id}
                  onChange={(value) => setFormData((prev) => ({ ...prev, portfolio_id: value || '' }))}
                  placeholder="None"
                  options={portfolios.map((portfolio) => ({
                    value: portfolio.id,
                    label: `${portfolio.portfolio_name}${portfolio.portfolio_code ? ` (${portfolio.portfolio_code})` : ''}`,
                  }))}
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.programme_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Programme
                </FieldLabelWithHelp>
                <SelectField
                  id="programme_id"
                  name="programme_id"
                  value={formData.programme_id}
                  onChange={(value) => setFormData((prev) => ({ ...prev, programme_id: value || '' }))}
                  placeholder="None"
                  options={programmes.map((programme) => ({
                    value: programme.id,
                    label: `${programme.programme_name}${programme.programme_code ? ` (${programme.programme_code})` : ''}`,
                  }))}
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.project_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Project
                </FieldLabelWithHelp>
                <SelectField
                  id="project_id"
                  name="project_id"
                  value={formData.project_id}
                  onChange={(value) => setFormData((prev) => ({ ...prev, project_id: value || '' }))}
                  placeholder="None"
                  options={projects.map((project) => ({
                    value: project.id,
                    label: `${project.project_name}${project.project_code ? ` (${project.project_code})` : ''}`,
                  }))}
                />
              </div>
            </div>
          </div>
          </div>

          <div className={formTab === 'benefit' ? 'space-y-4' : 'hidden'}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <FieldLabelWithHelp helpKey="public.benefits.benefit_category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Category *
                </FieldLabelWithHelp>
                <select
                  name="benefit_category"
                  value={formData.benefit_category}
                  onChange={handleChange}
                  required
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="financial">Financial</option>
                  <option value="operational">Operational</option>
                  <option value="strategic">Strategic</option>
                  <option value="compliance">Compliance</option>
                  <option value="customer">Customer</option>
                  <option value="employee">Employee</option>
                  <option value="technology">Technology</option>
                  <option value="environmental">Environmental</option>
                </select>
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.benefit_type" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Type *
                </FieldLabelWithHelp>
                <select
                  name="benefit_type"
                  value={formData.benefit_type}
                  onChange={handleChange}
                  required
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="quantifiable">Quantifiable</option>
                  <option value="qualitative">Qualitative</option>
                  <option value="intangible">Intangible</option>
                </select>
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.benefit_status" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                  Status *
                </FieldLabelWithHelp>
                <select
                  name="benefit_status"
                  value={formData.benefit_status}
                  onChange={handleChange}
                  required
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="identified">Identified</option>
                  <option value="planned">Planned</option>
                  <option value="in_progress">In Progress</option>
                  <option value="partially_realized">Partially Realized</option>
                  <option value="realized">Realized</option>
                  <option value="lost">Lost</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.measurement_unit" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Measurement Unit
                </FieldLabelWithHelp>
                <select
                  name="measurement_unit"
                  value={formData.measurement_unit}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="currency">Currency</option>
                  <option value="percentage">Percentage</option>
                  <option value="count">Count</option>
                  <option value="hours">Hours</option>
                  <option value="score">Score</option>
                  <option value="text">Text</option>
                  <option value="customer_satisfaction">Customer Satisfaction</option>
                  <option value="employee_satisfaction">Employee Satisfaction</option>
                </select>
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.tracking_frequency" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Tracking Frequency
                </FieldLabelWithHelp>
                <select
                  name="tracking_frequency"
                  value={formData.tracking_frequency}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annually">Annually</option>
                  <option value="on_demand">On Demand</option>
                </select>
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.benefit_owner_user_id" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" listOptions={false}>
                  Benefit Owner
                </FieldLabelWithHelp>
                <SelectField
                  id="benefit_owner_user_id"
                  name="benefit_owner_user_id"
                  value={formData.benefit_owner_user_id}
                  onChange={(value) => setFormData((prev) => ({ ...prev, benefit_owner_user_id: value || '' }))}
                  placeholder="None"
                  searchPlaceholder="Search owners..."
                  forceSearchable
                  options={users.map((user) => ({
                    value: user.id,
                    label: user.full_name || user.email,
                  }))}
                />
              </div>
            </div>
          </div>

          <div className={formTab === 'values' ? 'space-y-4' : 'hidden'}>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <FieldLabelWithHelp helpKey="public.benefits.baseline_value" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Baseline Value
                </FieldLabelWithHelp>
                <SmartAmountInput
                  value={formData.baseline_value}
                  onChange={(value) => setFormData(prev => ({ ...prev, baseline_value: value }))}
                  placeholder="e.g., 100k"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.target_value" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Target Value
                </FieldLabelWithHelp>
                <SmartAmountInput
                  value={formData.target_value}
                  onChange={(value) => setFormData(prev => ({ ...prev, target_value: value }))}
                  placeholder="e.g., 500k"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.current_value" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Current Value
                </FieldLabelWithHelp>
                <SmartAmountInput
                  value={formData.current_value}
                  onChange={(value) => setFormData(prev => ({ ...prev, current_value: value }))}
                  placeholder="e.g., 250k"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.realized_value" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Realized Value
                </FieldLabelWithHelp>
                <SmartAmountInput
                  value={formData.realized_value}
                  onChange={(value) => setFormData(prev => ({ ...prev, realized_value: value }))}
                  placeholder="e.g., 200k"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.estimated_value" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" isAmount>
                  Estimated Value
                </FieldLabelWithHelp>
                <SmartAmountInput
                  value={formData.estimated_value}
                  onChange={(value) => setFormData(prev => ({ ...prev, estimated_value: value }))}
                  placeholder="e.g., 1m"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.realized_value_currency" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" isAmount>
                  Realized Value (Currency)
                </FieldLabelWithHelp>
                <SmartAmountInput
                  value={formData.realized_value_currency}
                  onChange={(value) => setFormData(prev => ({ ...prev, realized_value_currency: value }))}
                  placeholder="e.g., 150k"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.value_currency" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Currency
                </FieldLabelWithHelp>
                <select
                  name="value_currency"
                  value={formData.value_currency}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="JPY">JPY</option>
                  <option value="CAD">CAD</option>
                  <option value="AUD">AUD</option>
                </select>
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.realization_probability" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Realization Probability (%)
                </FieldLabelWithHelp>
                <input
                  type="number"
                  name="realization_probability"
                  value={formData.realization_probability || ''}
                  onChange={handleChange}
                  min="0"
                  max="100"
                  step="0.1"
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
            </div>
          </div>

          <div className={formTab === 'details' ? 'space-y-6' : 'hidden'}>
          {/* Timeline */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white border-b border-gray-200 dark:border-gray-700 pb-2 flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              Timeline
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <FieldLabelWithHelp helpKey="public.benefits.expected_realization_date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Expected Realization Date
                </FieldLabelWithHelp>
                <RegionalDateInput eventStyle
                  name="expected_realization_date"
                  value={formData.expected_realization_date}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <div>
                <FieldLabelWithHelp helpKey="public.benefits.actual_realization_date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Actual Realization Date
                </FieldLabelWithHelp>
                <RegionalDateInput eventStyle
                  name="actual_realization_date"
                  value={formData.actual_realization_date}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white border-b border-gray-200 dark:border-gray-700 pb-2">
              Notes
            </h3>
            <div>
              <textarea
                name="notes"
                value={formData.notes}
                onChange={handleChange}
                rows={3}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="Additional notes..."
              />
            </div>
          </div>
          </div>

          {/* Form Actions */}
          <div className="flex justify-end gap-4 pt-4 border-t border-gray-200 dark:border-gray-700">
            <HoldButton
              entityType="benefit"
              entityId={benefit?.id}
              formData={formData}
              onHoldComplete={onHoldComplete || onCancel}
            />
            <button
              type="button"
              onClick={onCancel}
              className="px-6 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || (!formData.portfolio_id && !formData.programme_id && !formData.project_id)}
              className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : benefit ? 'Update Benefit' : 'Create Benefit'}
            </button>
          </div>
        </form>
  );

  if (usePageLayout) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-6">
        {formHeader}
        {auditTabs}
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
          {formTab === 'audit' ? auditPanel : formBody}
        </div>
      </div>
    );
  }
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        {formHeader}
        {auditTabs}
        {formTab === 'audit' ? auditPanel : formBody}
      </div>
    </div>
  );
}

// v1345 slice 4: field help for this component (public.benefits.<column>). It carries its own scope,
// so every page that renders it shows the help.
const HELP_KEYS = [
  'benefit_code', 'benefit_name', 'benefit_description', 'portfolio_id', 'programme_id', 'project_id',
  'benefit_category', 'benefit_type', 'benefit_status', 'measurement_unit', 'tracking_frequency',
  'benefit_owner_user_id', 'baseline_value', 'target_value', 'current_value', 'realized_value',
  'estimated_value', 'realized_value_currency', 'value_currency', 'realization_probability',
  'expected_realization_date', 'actual_realization_date',
].map((name) => `public.benefits.${name}`)

export default function BenefitForm(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <BenefitFormBody {...props} />
    </FieldHelpScope>
  )
}
