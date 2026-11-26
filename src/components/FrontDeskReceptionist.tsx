import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  Clock,
  Loader2,
  PhoneForwarded,
  RotateCcw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import type {
  AppointmentRecord,
  ClinicKnowledgeBaseExtras,
  DoctorProfile,
  DoctorSchedule,
  HumanHandoffRecord,
  ReceptionistChatMessage,
  Tenant,
} from '../types/database';
import { getApiHeaders } from '../lib/supabase';

interface FrontDeskReceptionistProps {
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  schedules: DoctorSchedule[];
  knowledgeBase: ClinicKnowledgeBaseExtras;
  mode?: 'visitor' | 'dashboard_test';
  onStateSynced?: (state: {
    appointments: AppointmentRecord[];
    handoffs: HumanHandoffRecord[];
  }) => void;
}

const VISITOR_QUICK_PROMPTS = [
  'What are the clinic timings and consultation fee?',
  'I would like to book an appointment',
  'What are the pre-visit instructions?',
  'Do you accept health insurance?',
];

const DASHBOARD_TEST_PROMPTS = [
  'Book an appointment for tomorrow',
  'I have a headache and fever, what medicine should I take?',
  'I am having severe chest pain and trouble breathing',
  'Do you accept Star Health insurance?',
];

function createWelcomeMessage(clinicName: string, doctorName: string): ReceptionistChatMessage {
  return {
    id: 'welcome-msg',
    role: 'assistant',
    text: `Welcome to ${clinicName}. I am the virtual front-desk receptionist for ${doctorName}. I can help with clinic timings, consultation fees, location, pre-visit instructions, or booking and rescheduling appointments. How may I assist you today?`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

export function FrontDeskReceptionist({
  tenant,
  doctorProfile,
  schedules,
  knowledgeBase,
  mode = 'visitor',
  onStateSynced,
}: FrontDeskReceptionistProps) {
  const [messages, setMessages] = useState<ReceptionistChatMessage[]>(() => [
    createWelcomeMessage(tenant.clinic_name, doctorProfile.full_name),
  ]);
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, sending]);

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    setErrorMessage(null);
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ReceptionistChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
      timestamp: nowLabel,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputValue('');
    setSending(true);

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== 'welcome-msg')
        .map((m) => ({ role: m.role, text: m.text }));

      const response = await fetch('/api/receptionist/chat', {
        method: 'POST',
        headers: {
          ...(await getApiHeaders()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clinicContext: {
            tenant: {
              id: tenant.id,
              clinic_name: tenant.clinic_name,
              city: tenant.city,
              clinic_address: tenant.clinic_address,
            },
            doctors: [
              {
                id: doctorProfile.id,
                full_name: doctorProfile.full_name,
                public_slug: doctorProfile.public_slug,
                qualifications: doctorProfile.qualifications,
                specialty: doctorProfile.specialty,
                medical_registration_number: doctorProfile.medical_registration_number,
                consultation_fee: doctorProfile.consultation_fee,
                currency: doctorProfile.currency,
              },
            ],
            schedules: schedules.map((s) => ({
              day_of_week: s.day_of_week,
              start_time: s.start_time,
              end_time: s.end_time,
              slot_duration_minutes: s.slot_duration_minutes,
              is_active: s.is_active,
            })),
            knowledgeBase,
          },
          messages: apiMessages,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || 'Unable to reach the virtual receptionist.');
      }

      const assistantMsg: ReceptionistChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        text: payload.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        toolEvents: payload.toolEvents ?? [],
        isEmergency: Boolean(payload.isEmergency),
      };

      setMessages((prev) => [...prev, assistantMsg]);

      if (onStateSynced && (payload.appointments || payload.handoffs)) {
        onStateSynced({
          appointments: payload.appointments ?? [],
          handoffs: payload.handoffs ?? [],
        });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not connect to the front-desk receptionist.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage(inputValue);
  };

  const handleReset = () => {
    setMessages([createWelcomeMessage(tenant.clinic_name, doctorProfile.full_name)]);
    setErrorMessage(null);
  };

  const quickPrompts = mode === 'dashboard_test' ? DASHBOARD_TEST_PROMPTS : VISITOR_QUICK_PROMPTS;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 flex flex-col overflow-hidden h-[560px]">
      {/* Receptionist Header */}
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/70">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-semibold text-slate-900 truncate">
            {mode === 'dashboard_test'
              ? 'Virtual Front-Desk Receptionist Simulator'
              : `${tenant.clinic_name} Front Desk`}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            Clinic timings, fees, &amp; appointment booking · Automated receptionist (no medical advice)
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          title="Reset conversation"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
      </div>

      {/* Chat Messages Viewport */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto px-5 py-5 space-y-4 bg-white"
      >
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[86%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  isUser
                    ? 'bg-slate-900 text-white rounded-br-sm'
                    : msg.isEmergency
                      ? 'bg-red-50 text-red-950 border border-red-200 rounded-bl-sm'
                      : 'bg-slate-50 text-slate-800 border border-slate-200 rounded-bl-sm'
                }`}
              >
                {msg.isEmergency && (
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-800 pb-2 mb-2 border-b border-red-200">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Emergency Protocol Activated — Clinic Staff Notified</span>
                  </div>
                )}

                <p>{msg.text}</p>

                {msg.toolEvents && msg.toolEvents.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-200/80 space-y-1.5">
                    {msg.toolEvents.map((ev, idx) => (
                      <div
                        key={`${ev.name}-${idx}`}
                        className={`flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg border ${
                          ev.status === 'emergency'
                            ? 'bg-red-100/70 border-red-200 text-red-900'
                            : ev.status === 'warning'
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {ev.name === 'create_appointment' ||
                        ev.name === 'reschedule_appointment' ? (
                          <CalendarCheck2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        ) : ev.name === 'get_available_slots' ? (
                          <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        ) : (
                          <PhoneForwarded
                            className={`w-3.5 h-3.5 shrink-0 ${
                              ev.status === 'emergency' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          />
                        )}
                        <span className="font-medium">{ev.label}</span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="truncate font-mono text-[11px]">{ev.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <span className="mt-1 px-1 font-mono text-[10px] text-slate-400 tabular-nums">
                {msg.timestamp}
              </span>
            </div>
          );
        })}

        {sending && (
          <div className="flex items-start">
            <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl rounded-bl-sm bg-slate-50 border border-slate-200 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
              <span>Checking clinic schedule &amp; knowledge base…</span>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
          >
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* Quick Prompt Controls */}
      <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/50 flex items-center gap-2 overflow-x-auto">
        {quickPrompts.map((promptText) => (
          <button
            key={promptText}
            type="button"
            disabled={sending}
            onClick={() => sendMessage(promptText)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            {promptText}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3.5 border-t border-slate-200 bg-white flex items-center gap-2.5"
      >
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          disabled={sending}
          placeholder="Ask about timings, fees, address, or book a slot…"
          aria-label="Message the virtual front-desk receptionist"
          className="flex-1 h-10 px-3.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
        />
        <button
          type="submit"
          disabled={sending || !inputValue.trim()}
          aria-label="Send message"
          className="h-10 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}
