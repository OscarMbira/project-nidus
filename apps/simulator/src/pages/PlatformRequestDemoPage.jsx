/**
 * Platform Request Demo Page
 * 
 * Dedicated demo request page for Platform with Platform-specific styling
 */

import React, { useState } from 'react';
import FieldLabelWithHelp from '@nidus/ui/FieldLabelWithHelp'
import { FieldHelpScope } from '@nidus/shared/context/FieldHelpContext'
import { Calendar, Clock, Users, Video, CheckCircle } from 'lucide-react';
import Button from '@nidus/ui/Button';
import Card from '@nidus/ui/Card';
import PlatformHeader from '../components/homepage/PlatformHeader';
import PlatformFooter from '../components/homepage/PlatformFooter';
import RegionalDateInput from '@nidus/ui/RegionalDateInput'

const PlatformRequestDemoPage = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    company: '',
    phone: '',
    preferredDate: '',
    preferredTime: '',
    teamSize: '',
    message: ''
  });
  const [submitted, setSubmitted] = useState(false);

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // TODO: Implement demo request submission logic
    console.log('Platform demo request submitted:', { ...formData, platform: 'platform' });
    setSubmitted(true);
    // Reset form after 3 seconds
    setTimeout(() => {
      setSubmitted(false);
      setFormData({
        name: '',
        email: '',
        company: '',
        phone: '',
        preferredDate: '',
        preferredTime: '',
        teamSize: '',
        message: ''
      });
    }, 3000);
  };

  return (
    <div className="bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 min-h-screen">
      {/* Header - Platform styling */}
      <PlatformHeader />

      {/* Hero Section - Platform colors */}
      <section className="relative text-gray-900 dark:text-white py-20 md:py-32 overflow-hidden" style={{ background: 'linear-gradient(135deg, #457B9D 0%, #1D3557 100%)' }}>
        <div className="absolute inset-0 opacity-30">
          <svg width="100" height="100" xmlns="http://www.w3.org/2000/svg" className="absolute top-0 right-0 w-1/2 h-full">
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="1"/>
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)"/>
          </svg>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
          <h1 className="text-4xl md:text-5xl font-bold mb-4" style={{ opacity: 0.95 }}>
            Request a Platform Demo
          </h1>
          <p className="text-xl max-w-3xl mx-auto mb-4" style={{ opacity: 0.95 }}>
            See Project Nidus Platform in action. Schedule a personalized demo and discover how we can transform your project management workflow with structured methodologies and powerful tools.
          </p>
          <div className="mt-4 inline-flex items-center px-4 py-2 rounded-full text-sm font-medium bg-white/20 backdrop-blur-sm">
            <span className="mr-2">Demo for:</span>
            <span className="font-bold">Platform (Project Management)</span>
          </div>
        </div>
      </section>

      {/* Benefits Section */}
      <section className="py-16 bg-white dark:bg-gray-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-12">
            <div className="text-center">
              <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900 rounded-full flex items-center justify-center mx-auto mb-4">
                <Video className="w-8 h-8 text-blue-600 dark:text-blue-400" />
              </div>
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">Live Walkthrough</h3>
              <p className="text-gray-600 dark:text-gray-300">See real-time demonstrations of key features and workflows</p>
            </div>
            <div className="text-center">
              <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900 rounded-full flex items-center justify-center mx-auto mb-4">
                <Users className="w-8 h-8 text-blue-600 dark:text-blue-400" />
              </div>
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">Personalized Experience</h3>
              <p className="text-gray-600 dark:text-gray-300">Tailored to your team size, industry, and specific needs</p>
            </div>
            <div className="text-center">
              <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900 rounded-full flex items-center justify-center mx-auto mb-4">
                <Clock className="w-8 h-8 text-blue-600 dark:text-blue-400" />
              </div>
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">Flexible Scheduling</h3>
              <p className="text-gray-600 dark:text-gray-300">Choose a time that works best for your team</p>
            </div>
          </div>
        </div>
      </section>

      {/* Demo Request Form */}
      <section className="py-16 bg-gray-50 dark:bg-gray-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          {submitted ? (
            <Card className="p-8 bg-white dark:bg-gray-800 text-center">
              <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Demo Request Submitted!</h2>
              <p className="text-gray-600 dark:text-gray-300 mb-2">
                Thank you for your interest in Project Nidus Platform.
              </p>
              <p className="text-gray-600 dark:text-gray-300">
                Our team will contact you within 24 hours to schedule your Platform demo.
              </p>
            </Card>
          ) : (
            <Card className="p-8 bg-white dark:bg-gray-800">
              <div className="mb-6">
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Schedule Your Platform Demo</h2>
                <p className="text-gray-600 dark:text-gray-300">
                  Fill out the form below and we'll get back to you to schedule a convenient time.
                </p>
              </div>
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <FieldLabelWithHelp helpKey="public.demo_requests.full_name" htmlFor="name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                      Full Name *
                    </FieldLabelWithHelp>
                    <input
                      type="text"
                      id="name"
                      name="name"
                      required
                      value={formData.name}
                      onChange={handleChange}
                      className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="John Doe"
                    />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey="public.demo_requests.email" htmlFor="email" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                      Email Address *
                    </FieldLabelWithHelp>
                    <input
                      type="email"
                      id="email"
                      name="email"
                      required
                      value={formData.email}
                      onChange={handleChange}
                      className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="john@company.com"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <FieldLabelWithHelp helpKey="public.demo_requests.company" htmlFor="company" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2" required>
                      Company Name *
                    </FieldLabelWithHelp>
                    <input
                      type="text"
                      id="company"
                      name="company"
                      required
                      value={formData.company}
                      onChange={handleChange}
                      className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="Acme Inc."
                    />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey="public.demo_requests.phone" htmlFor="phone" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Phone Number
                    </FieldLabelWithHelp>
                    <input
                      type="tel"
                      id="phone"
                      name="phone"
                      value={formData.phone}
                      onChange={handleChange}
                      className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      placeholder="+1 (555) 123-4567"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <FieldLabelWithHelp helpKey="public.demo_requests.preferred_date" htmlFor="preferredDate" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Preferred Date
                    </FieldLabelWithHelp>
                    <RegionalDateInput eventStyle
                      id="preferredDate"
                      name="preferredDate"
                      value={formData.preferredDate}
                      onChange={handleChange}
                      className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <FieldLabelWithHelp helpKey="public.demo_requests.preferred_time" htmlFor="preferredTime" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Preferred Time
                    </FieldLabelWithHelp>
                    <select
                      id="preferredTime"
                      name="preferredTime"
                      value={formData.preferredTime}
                      onChange={handleChange}
                      className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Select a time</option>
                      <option value="09:00">9:00 AM</option>
                      <option value="10:00">10:00 AM</option>
                      <option value="11:00">11:00 AM</option>
                      <option value="12:00">12:00 PM</option>
                      <option value="13:00">1:00 PM</option>
                      <option value="14:00">2:00 PM</option>
                      <option value="15:00">3:00 PM</option>
                      <option value="16:00">4:00 PM</option>
                      <option value="17:00">5:00 PM</option>
                    </select>
                  </div>
                </div>

                <div>
                  <FieldLabelWithHelp helpKey="public.demo_requests.team_size" htmlFor="teamSize" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Team Size
                  </FieldLabelWithHelp>
                  <select
                    id="teamSize"
                    name="teamSize"
                    value={formData.teamSize}
                    onChange={handleChange}
                    className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select team size</option>
                    <option value="1-5">1-5 people</option>
                    <option value="6-10">6-10 people</option>
                    <option value="11-25">11-25 people</option>
                    <option value="26-50">26-50 people</option>
                    <option value="51-100">51-100 people</option>
                    <option value="100+">100+ people</option>
                  </select>
                </div>

                <div>
                  <FieldLabelWithHelp helpKey="public.demo_requests.message" htmlFor="message" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Additional Information
                  </FieldLabelWithHelp>
                  <textarea
                    id="message"
                    name="message"
                    rows="4"
                    value={formData.message}
                    onChange={handleChange}
                    className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                    placeholder="Tell us about your project management needs, specific features you'd like to see, or any questions you have..."
                  ></textarea>
                </div>

                <Button 
                  type="submit" 
                  className="w-full text-gray-900 dark:text-white" 
                  size="lg"
                  style={{ background: '#E63946' }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#d62839'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#E63946'}
                >
                  <Calendar className="w-5 h-5 inline-block mr-2" />
                  Request Platform Demo
                </Button>
              </form>
            </Card>
          )}
        </div>
      </section>
      
      {/* Footer */}
      <PlatformFooter />
    </div>
  );
};

// v1345 slice 4 Simulator parity: field help (sim.* keys aliased to the Platform help).
const HELP_KEYS = [
  'public.demo_requests.full_name',
  'public.demo_requests.email',
  'public.demo_requests.company',
  'public.demo_requests.phone',
  'public.demo_requests.preferred_date',
  'public.demo_requests.preferred_time',
  'public.demo_requests.team_size',
  'public.demo_requests.message',
]

function PlatformRequestDemoPageWithHelp(props) {
  return (
    <FieldHelpScope helpKeys={HELP_KEYS}>
      <PlatformRequestDemoPage {...props} />
    </FieldHelpScope>
  )
}

export default PlatformRequestDemoPageWithHelp