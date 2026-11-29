/**
 * QualityOnHold Page
 *
 * Displays quality activities that have been put on hold.
 * Uses the EntityHoldQueue component for consistent UI.
 *
 * @version v201
 * @created 2026-01-31
 */

import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import { EntityHoldQueue } from '../../components/shared-app/EntityHoldQueue';

export function QualityOnHold() {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button aria-label="Back"
                type="button"
                onClick={() => navigate(-1)}
                className="p-2 text-gray-500 dark:text-gray-400 hover:text-white hover:bg-gray-800 rounded-lg transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Quality Activities On Hold</h1>
                <p className="text-gray-500 dark:text-gray-400 mt-1">
                  Resume or manage your saved quality activity drafts
                </p>
              </div>
            </div>
            <Link
              to="/app/quality/create"
              className="inline-flex items-center gap-2 px-4 py-2
                bg-blue-600 hover:bg-blue-700
                text-white font-medium rounded-lg
                transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New Activity</span>
            </Link>
          </div>
        </div>

        {/* Hold Queue */}
        <EntityHoldQueue
          entityType="quality"
          showSearch={true}
          showFilters={true}
          showLimitMeter={true}
        />
      </div>
    </div>
  );
}

export default QualityOnHold;
