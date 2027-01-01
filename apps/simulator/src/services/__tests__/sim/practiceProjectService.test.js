/**
 * Practice Project Service Unit Tests
 * Tests for practiceProjectService.js
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as practiceProjectService from '../../sim/practiceProjectService'
import { simDb } from '../../supabase/supabaseClient'

// Mock simDb
vi.mock('../../supabase/supabaseClient', () => ({
  simDb: {
    from: vi.fn(),
    auth: {
      getUser: vi.fn()
    },
    rpc: vi.fn()
  }
}))

describe('practiceProjectService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('getMyPracticeProjects', () => {
    it('should fetch practice projects for current user', async () => {
      const mockProjects = [
        { id: 'project-1', project_name: 'Test Project 1', created_by: 'user-id' },
        { id: 'project-2', project_name: 'Test Project 2', created_by: 'user-id' }
      ]

      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: mockProjects, error: null })
      }

      simDb.from.mockReturnValue(query)
      simDb.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-id' } } })

      const result = await practiceProjectService.getMyPracticeProjects()

      expect(result.success).toBe(true)
      expect(result.data).toEqual(mockProjects)
      expect(simDb.from).toHaveBeenCalledWith('practice_projects')
    })

    it('should handle errors when fetching projects', async () => {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: null, error: { message: 'Database error' } })
      }

      simDb.from.mockReturnValue(query)
      simDb.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-id' } } })

      const result = await practiceProjectService.getMyPracticeProjects()

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
    })
  })

  describe('createPracticeProject', () => {
    it('should create a new practice project', async () => {
      const projectData = {
        project_name: 'New Practice Project',
        project_description: 'Test description'
      }

      const mockProject = { id: 'new-project-id', ...projectData }

      const query = {
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: mockProject, error: null })
      }

      simDb.from.mockReturnValue(query)
      simDb.auth.getUser.mockResolvedValue({ data: { user: { id: 'auth-user-id' } } })

      const result = await practiceProjectService.createPracticeProject({ ...projectData, budget_amount: '', planned_start_date: '' })

      expect(result.success).toBe(true)
      expect(result.data).toEqual(mockProject)
      expect(simDb.from).toHaveBeenCalledWith('practice_projects')
      const row = query.insert.mock.calls[0][0]
      // Owned by the sign-in id (sim.practice_projects.user_id → auth.users; v1758 row rule).
      expect(row.user_id).toBe('auth-user-id')
      // Blank boxes are saved as empty values; the table has no created_by column.
      expect(row.budget_amount).toBeNull()
      expect(row.planned_start_date).toBeNull()
      expect(row).not.toHaveProperty('created_by')
    })
  })

  describe('getPracticeProjectById', () => {
    it('should fetch a practice project by ID', async () => {
      const mockProject = { id: 'project-id', project_name: 'Test Project' }

      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: mockProject, error: null })
      }

      simDb.from.mockReturnValue(query)

      const result = await practiceProjectService.getPracticeProjectById('project-id')

      expect(result.success).toBe(true)
      expect(result.data).toEqual(mockProject)
    })
  })
})
