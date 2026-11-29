/**
 * Platform Registration Page
 * 
 * Dedicated registration page for Platform with Platform-specific styling
 */

import { useState, useEffect } from 'react'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { useNavigate, Link, useSearchParams, useLocation } from 'react-router-dom'
import { supabase } from '../../services/supabaseClient'
import { normalizeSupabaseAuthError } from '@nidus/shared/utils/authErrorMessage'
import { Mail, Lock, User, AlertCircle, Loader, UserPlus, Briefcase, CheckCircle2 } from 'lucide-react'
import { registerForPlatform, PLATFORMS } from '../../services/unifiedSubscriptionService'
import { recordSignupConversion } from '@nidus/shared/services/affiliateService'
import {
  sendWelcomeEmail,
  ACCOUNT_EMAIL_VERIFICATION_ENABLED,
  requestEmailVerificationToken,
  sendAccountVerificationEmail,
} from '../../services/registrationEmailService'
import MainHeader from '../../components/homepage/MainHeader'
import PlatformFooter from '../../components/homepage/PlatformFooter'
import { REGISTRATION_INTENT_STORAGE_KEY } from '../onboarding/RegistrationEntryChoice'

function PlatformRegisterBody() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(false)
  const [invitationToken, setInvitationToken] = useState(null)

  useEffect(() => {
    const invitation = searchParams.get('invitation')?.trim()
    if (invitation) {
      // Organisation / PMO invites use the same accept page as project invitations.
      // Direct supabase.auth.signUp here often 504s; /i/{token} uses accept-invitation edge function.
      const declineSuffix = searchParams.get('action') === 'decline' ? '?action=decline' : ''
      navigate(`/i/${encodeURIComponent(invitation)}${declineSuffix}`, { replace: true })
      return
    }

    checkAuth()
  }, [searchParams, navigate])

  const checkAuth = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        navigate('/dashboard', { replace: true })
      }
    } catch (error) {
      // User not authenticated, stay on register page
    }
  }

  const fetchInvitationDetails = async (token) => {
    try {
      // Fetch invitation details to pre-fill email
      const { data, error } = await supabase
        .from('organisation_invitations')
        .select('invited_email, role_name, organisation_id')
        .eq('invitation_token', token)
        .eq('invitation_status', 'pending')
        .eq('is_deleted', false)
        .single()

      if (!error && data) {
        setEmail(data.invited_email)
      }
    } catch (err) {
      console.warn('Could not fetch invitation details:', err)
      // Continue without pre-filling
    }
  }

  const handleRegister = async (e) => {
    e.preventDefault()
    setError(null)
    setSuccess(false)

    // Validation
    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long')
      return
    }

    setLoading(true)

    try {
      // Sign up with Supabase Auth
      const { data, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: invitationToken 
            ? `${window.location.origin}/auth/confirm-email?invitation=${invitationToken}`
            : `${window.location.origin}/auth/confirm-email`,
          data: {
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
            selected_platforms: { platform: true, simulator: false },
            invitation_token: invitationToken || null, // Store invitation token for later use
          },
        },
      })

      if (authError) throw authError

      if (data.user) {
        try {
          await recordSignupConversion(data.user.id, 'platform')
        } catch (affiliateErr) {
          console.warn('Affiliate conversion not recorded:', affiliateErr)
        }

        // Platform registration will happen AFTER email confirmation
        // when the user has an authenticated session
        // We store the platform preference in user metadata for later use
        
        // Check if email confirmation is required
        if (data.user && !data.session) {
          // Email confirmation required - platform registration will happen after confirmation
          setSuccess(true)
        } else if (data.session) {
          // If instant login (no email confirmation), register for platform now
          try {
            await registerForPlatform(data.user.id, PLATFORMS.PLATFORM)
            console.log('Successfully registered for Platform')
          } catch (pmError) {
            console.error('Error registering for Platform:', pmError)
            // Continue anyway - can be registered later
          }

          // public.users row creation is otherwise deferred to PlatformAccountSetup.jsx —
          // ensure it exists now (idempotent, same RPC that page itself calls) so the
          // RLS-gated calls below (email logging, request_email_verification) can resolve
          // auth.uid() to a real users.id instead of failing with "Not authenticated".
          try {
            await supabase.rpc('get_or_create_user', {
              p_auth_user_id: data.user.id,
              p_email: email,
              p_full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
              p_first_name: firstName.trim(),
              p_last_name: lastName.trim(),
              p_is_verified: false,
            })
          } catch (userRowErr) {
            console.warn('get_or_create_user pre-check failed (non-fatal, PlatformAccountSetup.jsx retries it):', userRowErr)
          }

          // Best-effort — never blocks registration if the email hiccups.
          // Sent via the reliable send-email/Resend-API path (same one invitations
          // use), not Supabase's own SMTP integration.
          try {
            await sendWelcomeEmail(email, firstName.trim())
          } catch (emailErr) {
            console.warn('Welcome email not sent:', emailErr)
          }

          // Inactive until ACCOUNT_EMAIL_VERIFICATION_ENABLED is flipped on — see
          // registrationEmailService.js.
          if (ACCOUNT_EMAIL_VERIFICATION_ENABLED) {
            try {
              const tokenResult = await requestEmailVerificationToken()
              if (tokenResult.success && tokenResult.token) {
                await sendAccountVerificationEmail(email, firstName.trim(), tokenResult.token)
              }
            } catch (verifyErr) {
              console.warn('Account verification email not sent:', verifyErr)
            }
          }

          // v918 follow-up: route straight into the Phase 5 wizard (Industry -> Professional
          // Role -> Email Verification -> Review -> Workspace Setup) instead of the older
          // PlatformAccountSetup.jsx page, which predates industry/role/provisioning and only
          // reached the new wizard as a fallback deep inside its own "Complete" handler.
          // v982: forward the entry-choice screen's intent (state first, sessionStorage
          // fallback covers a refresh mid-form) so OrganisationSetup.jsx can gate the PMO
          // Admin toggle without re-asking the question.
          let regIntent = location.state?.intent || null
          if (!regIntent) {
            try {
              regIntent = sessionStorage.getItem(REGISTRATION_INTENT_STORAGE_KEY) || null
            } catch (err) {
              // sessionStorage unavailable — proceed without a remembered intent
            }
          }
          navigate('/onboarding/organisation-setup', { replace: true, state: { intent: regIntent } })
        }
      }
    } catch (error) {
      console.error('Registration error:', error)
      setError(
        normalizeSupabaseAuthError(error, 'An error occurred during registration.')
      )
    } finally {
      setLoading(false)
    }
  }

  const handleResendConfirmation = async () => {
    if (!email) {
      setError('Email address is required to resend confirmation')
      return
    }

    setError(null)

    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/confirm-email`,
        },
      })

      if (resendError) {
        setError(
          normalizeSupabaseAuthError(resendError, 'Failed to resend confirmation email.')
        )
      } else {
        setError(null)
        alert('Confirmation email has been resent. Please check your inbox.')
      }
    } catch (err) {
      console.error('Resend confirmation error:', err)
      setError(
        normalizeSupabaseAuthError(
          err,
          'An error occurred while resending the confirmation email.'
        )
      )
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col">
      {/* Header - Hide Platform/Simulator product buttons on Platform signup */}
      <MainHeader hidePlatformButton={true} hideSimulatorButton={true} />
      
      <div className="flex-1 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full space-y-8">
          <div>
            <div className="flex justify-center">
              <div className="p-3 bg-blue-600 rounded-full">
                <UserPlus className="h-10 w-10 text-gray-900 dark:text-white" />
              </div>
            </div>
            <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900 dark:text-white">
              Create your Platform account
            </h2>
            <p className="mt-2 text-center text-sm text-gray-600 dark:text-gray-400">
              Or{' '}
              <Link
                to="/platform/login"
                className="font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400"
              >
                sign in to your existing account
              </Link>
            </p>
          </div>

          <div className="mt-8">
            {success ? (
              <div className="rounded-md bg-blue-50 dark:bg-blue-900/20 p-4 border-2 border-blue-500">
                <div className="flex">
                  <div className="flex-shrink-0">
                    <CheckCircle2 className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="ml-3">
                    <h3 className="text-sm font-medium text-blue-800 dark:text-blue-200">
                      Registration successful!
                    </h3>
                    <div className="mt-2 text-sm text-blue-700 dark:text-blue-300">
                      <p>We've sent a confirmation email to <strong className="text-blue-600 dark:text-blue-400">{email}</strong>.</p>
                      <p className="mt-1">Please check your inbox and click the confirmation link to activate your account.</p>
                      <p className="mt-2 text-xs">
                        Didn't receive the email? Check your spam folder or{' '}
                        <button
                          type="button"
                          onClick={handleResendConfirmation}
                          className="font-medium underline hover:text-blue-900 dark:hover:text-blue-100"
                        >
                          resend confirmation email
                        </button>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <form className="space-y-6" onSubmit={handleRegister}>
                {error && (
                  <div className="rounded-md bg-red-50 dark:bg-red-900/20 p-4">
                    <div className="flex">
                      <div className="flex-shrink-0">
                        <AlertCircle className="h-5 w-5 text-red-700 dark:text-red-400" />
                      </div>
                      <div className="ml-3">
                        <h3 className="text-sm font-medium text-red-800 dark:text-red-200 whitespace-pre-wrap break-words">
                          {error}
                        </h3>
                      </div>
                    </div>
                  </div>
                )}

                {/* Platform Selection - Auto-selected based on route */}
                <div>
                  <FieldLabelWithHelp helpKey="public.sign_up.platform" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                    Platform
                  </FieldLabelWithHelp>
                  <div className="p-4 border-2 border-blue-500 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                    <div className="flex items-center">
                      <div className="flex-shrink-0 p-2 rounded-lg bg-blue-100 dark:bg-blue-800">
                        <Briefcase className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                      </div>
                      <div className="ml-3 flex-1">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          Platform
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          Real project management for your team
                        </p>
                      </div>
                      <CheckCircle2 className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    You're registering for Platform. <Link to="/simulator/register" className="text-blue-600 hover:text-blue-500">Need Simulator instead?</Link>
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <FieldLabelWithHelp helpKey="public.sign_up.first_name" htmlFor="firstName" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        First Name
                      </FieldLabelWithHelp>
                      <div className="mt-1 relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <User className="h-5 w-5 text-gray-500 dark:text-gray-400" />
                        </div>
                        <input
                          id="firstName"
                          name="firstName"
                          type="text"
                          autoComplete="given-name"
                          required
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          className="appearance-none block w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg placeholder-gray-400 focus:outline-none focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700 dark:text-white sm:text-sm"
                          placeholder="John"
                        />
                      </div>
                    </div>
                    <div>
                      <FieldLabelWithHelp helpKey="public.sign_up.last_name" htmlFor="lastName" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Last Name
                      </FieldLabelWithHelp>
                      <div className="mt-1 relative">
                        <input
                          id="lastName"
                          name="lastName"
                          type="text"
                          autoComplete="family-name"
                          required
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          className="appearance-none block w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg placeholder-gray-400 focus:outline-none focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700 dark:text-white sm:text-sm"
                          placeholder="Doe"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <FieldLabelWithHelp helpKey="public.sign_up.email" htmlFor="email" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Email address
                    </FieldLabelWithHelp>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Mail className="h-5 w-5 text-gray-500 dark:text-gray-400" />
                      </div>
                      <input
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="appearance-none block w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg placeholder-gray-400 focus:outline-none focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700 dark:text-white sm:text-sm"
                        placeholder="you@example.com"
                      />
                    </div>
                  </div>

                  <div>
                    <FieldLabelWithHelp helpKey="public.sign_up.password" htmlFor="password" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Password
                    </FieldLabelWithHelp>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Lock className="h-5 w-5 text-gray-500 dark:text-gray-400" />
                      </div>
                      <input
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="new-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="appearance-none block w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg placeholder-gray-400 focus:outline-none focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700 dark:text-white sm:text-sm"
                        placeholder="At least 6 characters"
                      />
                    </div>
                  </div>

                  <div>
                    <FieldLabelWithHelp helpKey="public.sign_up.confirm_password" htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Confirm Password
                    </FieldLabelWithHelp>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Lock className="h-5 w-5 text-gray-500 dark:text-gray-400" />
                      </div>
                      <input
                        id="confirmPassword"
                        name="confirmPassword"
                        type="password"
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="appearance-none block w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg placeholder-gray-400 focus:outline-none focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-700 dark:text-white sm:text-sm"
                        placeholder="Confirm your password"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full flex justify-center py-2 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {loading ? (
                      <>
                        <Loader className="h-5 w-5 animate-spin mr-2" />
                        Creating account...
                      </>
                    ) : (
                      'Create Platform account'
                    )}
                  </button>
                </div>
              </form>
            )}

            {!success && (
              <div className="mt-6">
                <div className="text-center text-sm text-gray-600 dark:text-gray-400">
                  Already have an account?{' '}
                  <Link
                    to="/platform/login"
                    className="font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400"
                  >
                    Sign in
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <PlatformFooter />
    </div>
  )
}

// v1345 slice 4: field help for this component (public.users.<column>). It carries its own scope,
// so every page that renders it shows the help.
// Public form: labels load their own public-form keys (anonymous visitors may read them, v1345 4o).
const HELP_KEYS = []

export default function PlatformRegister(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <PlatformRegisterBody {...props} />
    </FieldHelpScope>
  )
}
