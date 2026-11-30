/**
 * Project Types Management Page
 * CRUD operations for project_types lookup table
 * Route: /platform/pmo-admin/project-types
 * 
 * Optimized with:
 * - useCallback for event handlers and async functions
 * - useMemo for computed values
 * - memo for child components to prevent unnecessary re-renders
 */

import { useState, useEffect, useCallback, useMemo, memo, useRef } from 'react';
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { useNavigate } from 'react-router-dom';
import { Plus, Edit, Trash2, ArrowLeft, Save, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { isSharedSystemRow, SHARED_SYSTEM_ROW_MESSAGE } from '@nidus/shared/utils/sharedSystemRow'
import { getProjectTypes, createProjectType, updateProjectType, deleteProjectType } from '../../services/projectTypeService';
import { TableRowNumberHeader, TableRowNumberCell } from '@nidus/ui/Table'
import { getDisplayRowNumber } from '@nidus/shared/utils/tableRowNumberUtils'
import { platformDb } from '@nidus/supabase'
import DetailAuditTabList from '@nidus/ui/DetailAuditTabList'
import AuditDetailsPanel from '@nidus/ui/AuditDetailsPanel'
import AuditCard from '@nidus/ui/AuditCard'
import AuditField from '@nidus/ui/AuditField'
import AuditTimestampPair from '@nidus/ui/AuditTimestampPair'
import { resolveAuditUserLabels } from '@nidus/shared/utils/auditDisplayUtils'

// Memoized table row component to prevent unnecessary re-renders
const TypeTableRow = memo(function TypeTableRow({ type, onEdit, onDelete }) {
  return (
    <tr className="hover:bg-gray-750">
      <td className="px-6 py-4 whitespace-nowrap">
        <span className="text-sm font-mono text-gray-700 dark:text-gray-300">{type.type_code}</span>
      </td>
      <td className="px-6 py-4">
        <div className="flex items-center gap-2">
          {type.type_color && (
            <div
              className="w-4 h-4 rounded"
              style={{ backgroundColor: type.type_color }}
            ></div>
          )}
          <span className="text-sm text-gray-900 dark:text-gray-100">{type.type_name}</span>
        </div>
      </td>
      <td className="px-6 py-4 whitespace-nowrap">
        <span className="text-sm text-gray-600 dark:text-gray-400">{type.type_category || '—'}</span>
      </td>
      <td className="px-6 py-4 whitespace-nowrap">
        <span
          className={`px-2 py-1 text-xs rounded ${
            type.is_active
              ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
              : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'
          }`}
        >
          {type.is_active ? 'Active' : 'Inactive'}
        </span>
      </td>
      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onEdit(type)}
            className="text-blue-700 dark:text-blue-400 hover:text-blue-300"
            title="Edit"
          >
            <Edit className="h-4 w-4" />
          </button>
          <button
            onClick={() => onDelete(type)}
            className="text-red-700 dark:text-red-400 hover:text-red-300"
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
});

function ProjectTypesBody() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [projectTypes, setProjectTypes] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editingType, setEditingType] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formTab, setFormTab] = useState('details');
  const [auditUserLabels, setAuditUserLabels] = useState({});
  // Default form data constant to avoid recreating on each render
  const defaultFormData = useMemo(() => ({
    type_code: '',
    type_name: '',
    type_description: '',
    type_color: '#3B82F6',
    type_icon: '',
    type_category: '',
    is_active: true
  }), []);

  const [formData, setFormData] = useState(defaultFormData);

  // Memoize loadProjectTypes to prevent recreation on every render
  const loadProjectTypes = useCallback(async () => {
    try {
      setLoading(true);
      const result = await getProjectTypes({ active: undefined }); // Get all, including inactive
      if (result.success) {
        setProjectTypes(result.data || []);
      } else {
        toast.error('Failed to load project types');
      }
    } catch (error) {
      console.error('Error loading project types:', error);
      toast.error('Error loading project types');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjectTypes();
  }, [loadProjectTypes]);

  useEffect(() => {
    if (formTab !== 'audit' || !editingType) return;
    (async () => {
      const labels = await resolveAuditUserLabels(platformDb, [editingType.created_by, editingType.updated_by]);
      setAuditUserLabels(labels);
    })();
  }, [formTab, editingType]);

  // Memoize handleAdd to prevent recreation
  const handleAdd = useCallback(() => {
    setEditingType(null);
    setFormData(defaultFormData);
    setFormTab('details');
    setShowForm(true);
  }, [defaultFormData]);

  // Memoize handleEdit to prevent recreation
  const handleEdit = useCallback((type) => {
    if (isSharedSystemRow(type)) { toast.error(SHARED_SYSTEM_ROW_MESSAGE); return; }
    setEditingType(type);
    setFormTab('details');
    setFormData({
      type_code: type.type_code || '',
      type_name: type.type_name || '',
      type_description: type.type_description || '',
      type_color: type.type_color || '#3B82F6',
      type_icon: type.type_icon || '',
      type_category: type.type_category || '',
      is_active: type.is_active !== undefined ? type.is_active : true
    });
    setShowForm(true);
  }, []);

  // Memoize handleDelete to prevent recreation
  const handleDelete = useCallback(async (type) => {
    if (isSharedSystemRow(type)) { toast.error(SHARED_SYSTEM_ROW_MESSAGE); return; }
    if (!confirm(`Are you sure you want to delete "${type.type_name}"? This action cannot be undone.`)) {
      return;
    }

    try {
      const result = await deleteProjectType(type.id);
      if (result.success) {
        toast.success('Project type deleted successfully');
        loadProjectTypes();
      } else {
        toast.error(result.error || 'Failed to delete project type');
      }
    } catch (error) {
      console.error('Error deleting project type:', error);
      toast.error('Error deleting project type');
    }
  }, [loadProjectTypes]);

  // Use useRef to access latest formData without including it in dependencies
  const formDataRef = useRef(formData);
  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  // Memoize handleSubmit to prevent recreation
  const handleSubmit = useCallback(async (e) => {
    e.preventDefault();
    setSaving(true);

    try {
      let result;
      if (editingType) {
        result = await updateProjectType(editingType.id, formDataRef.current);
      } else {
        result = await createProjectType(formDataRef.current);
      }

      if (result.success) {
        toast.success(`Project type ${editingType ? 'updated' : 'created'} successfully`);
        setShowForm(false);
        setEditingType(null);
        loadProjectTypes();
      } else {
        console.error('Service returned error:', result.error);
        toast.error(result.error || `Failed to ${editingType ? 'update' : 'create'} project type`);
      }
    } catch (error) {
      console.error('Error saving project type:', error);
      toast.error(error.message || `Error ${editingType ? 'updating' : 'creating'} project type`);
    } finally {
      setSaving(false);
    }
  }, [editingType, loadProjectTypes]);

  // Memoize handleCancel to prevent recreation
  const handleCancel = useCallback(() => {
    setShowForm(false);
    setEditingType(null);
    setFormData(defaultFormData);
  }, [defaultFormData]);

  // Optimized form change handler using useCallback
  const handleFormChange = useCallback((field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  }, []);

  // Memoize sorted types to avoid recalculation on every render
  const sortedTypes = useMemo(() => {
    return [...projectTypes].sort((a, b) => a.type_name.localeCompare(b.type_name));
  }, [projectTypes]);

  // Memoize header content
  const headerContent = useMemo(() => (
    <div className="mb-8">
      <button
        onClick={() => navigate(-1)}
        className="flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-300 mb-4"
      >
        <ArrowLeft className="h-5 w-5" />
        Back to PMO Admin
      </button>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Project Types</h1>
          <p className="mt-2 text-gray-600 dark:text-gray-400">Manage project type definitions</p>
        </div>
        <button
          onClick={handleAdd}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
        >
          <Plus className="h-5 w-5" />
          Add Project Type
        </button>
      </div>
    </div>
  ), [navigate, handleAdd]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Loading project types...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        {headerContent}

        {/* Form */}
        {showForm && (
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6 mb-6">
            <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
              {editingType ? 'Edit Project Type' : 'Add Project Type'}
            </h2>
            <DetailAuditTabList activeTab={formTab} onChange={setFormTab} />
            {formTab === 'audit' ? (
              <div className="mt-4">
                {!editingType ? (
                  <p className="text-sm text-gray-600 dark:text-gray-400">Audit details appear after this project type is saved.</p>
                ) : (
                  <AuditDetailsPanel description="Who created or changed this project type.">
                    <AuditCard title="Identity" description="How this type is labelled.">
                      <AuditField label="Type code" value={editingType.type_code} />
                      <AuditField label="Type name" value={editingType.type_name} />
                    </AuditCard>
                    <AuditCard title="Classification" description="How this type is categorised.">
                      <AuditField label="Category" value={editingType.type_category} />
                      <AuditField label="Active" value={editingType.is_active ? 'Yes' : 'No'} />
                    </AuditCard>
                    <AuditCard title="Record history" description="When this type was created and last changed.">
                      <AuditField label="Created by" value={editingType.created_by ? auditUserLabels[editingType.created_by] || null : null} />
                      <AuditTimestampPair dateLabel="Created at" value={editingType.created_at} />
                      <AuditField label="Updated by" value={editingType.updated_by ? auditUserLabels[editingType.updated_by] || null : null} />
                      <AuditTimestampPair dateLabel="Last updated" value={editingType.updated_at} />
                    </AuditCard>
                  </AuditDetailsPanel>
                )}
              </div>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FieldLabelWithHelp helpKey="sim.project_types.type_code" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                    Type Code *
                  </FieldLabelWithHelp>
                  <input
                    type="text"
                    value={formData.type_code}
                    onChange={(e) => handleFormChange('type_code', e.target.value.toUpperCase().replace(/\s+/g, '_'))}
                    className="w-full px-4 py-2 bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., INTERNAL, CLIENT, R&D"
                    required
                  />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="sim.project_types.type_name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                    Type Name *
                  </FieldLabelWithHelp>
                  <input
                    type="text"
                    value={formData.type_name}
                    onChange={(e) => handleFormChange('type_name', e.target.value)}
                    className="w-full px-4 py-2 bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., Internal Project, Client Project"
                    required
                  />
                </div>
              </div>

              <div>
                <FieldLabelWithHelp helpKey="sim.project_types.type_description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Description
                </FieldLabelWithHelp>
                <textarea
                  value={formData.type_description}
                  onChange={(e) => handleFormChange('type_description', e.target.value)}
                  className="w-full px-4 py-2 bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  rows="3"
                  placeholder="Description of this project type"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <FieldLabelWithHelp helpKey="sim.project_types.type_color" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Color
                  </FieldLabelWithHelp>
                  <input
                    type="color"
                    value={formData.type_color}
                    onChange={(e) => handleFormChange('type_color', e.target.value)}
                    className="w-full h-10 bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg cursor-pointer"
                  />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="sim.project_types.type_icon" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Icon (Icon Name)
                  </FieldLabelWithHelp>
                  <input
                    type="text"
                    value={formData.type_icon}
                    onChange={(e) => handleFormChange('type_icon', e.target.value)}
                    className="w-full px-4 py-2 bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., folder, briefcase"
                  />
                </div>
                <div>
                  <FieldLabelWithHelp helpKey="sim.project_types.type_category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Category
                  </FieldLabelWithHelp>
                  <input
                    type="text"
                    value={formData.type_category}
                    onChange={(e) => handleFormChange('type_category', e.target.value)}
                    className="w-full px-4 py-2 bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., internal, external, client"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="is_active"
                  checked={formData.is_active}
                  onChange={(e) => handleFormChange('is_active', e.target.checked)}
                  className="w-4 h-4 text-blue-600 bg-gray-100 dark:bg-gray-700 border-gray-300 dark:border-gray-600 rounded focus:ring-blue-500"
                />
                <FieldLabelWithHelp helpKey="sim.project_types.is_active" htmlFor="is_active" className="text-sm text-gray-700 dark:text-gray-300">
                  Active
                </FieldLabelWithHelp>
              </div>

              <div className="flex items-center gap-3 pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Saving...' : editingType ? 'Update' : 'Create'}
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-600 text-gray-700 dark:text-gray-300 rounded-lg transition-colors"
                >
                  <X className="h-4 w-4" />
                  Cancel
                </button>
              </div>
            </form>
            )}
          </div>
        )}

        {/* Table */}
        <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead className="bg-gray-750">
                <tr>
                <TableRowNumberHeader className="!normal-case" />
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 uppercase tracking-wider">Code</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 uppercase tracking-wider">Name</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 uppercase tracking-wider">Category</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 uppercase tracking-wider">Status</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-700 dark:text-gray-300 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {sortedTypes.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-8 text-center text-gray-600 dark:text-gray-400">
                      No project types found. Click "Add Project Type" to create one.
                    </td>
                  </tr>
                ) : (
                  sortedTypes.map((type, index) => (
                    <TypeTableRow
                      key={type.id}
                      type={type}
                      onEdit={handleEdit}
                      onDelete={handleDelete}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// v1345 slice 4 Simulator parity: field help (sim.* keys aliased to the Platform help).
const HELP_KEYS = [
  'sim.project_types.type_code',
  'sim.project_types.type_name',
  'sim.project_types.type_description',
  'sim.project_types.type_color',
  'sim.project_types.type_icon',
  'sim.project_types.type_category',
  'sim.project_types.is_active',
]

export default function ProjectTypes(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <ProjectTypesBody {...props} />
    </FieldHelpScope>
  )
}
