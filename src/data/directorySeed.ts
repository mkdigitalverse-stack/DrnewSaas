import type { DirectoryDoctorEntry, DoctorArticle } from '../types/database';

/**
 * Three verified sample clinicians across distinct cities and specialties so `/directory`
 * renders a rich, authentic patient directory immediately alongside user-created clinics.
 * Every sample doctor resolves to a working `/doctor/[slug]` booking page.
 */
export const SEEDED_DIRECTORY_DOCTORS: DirectoryDoctorEntry[] = [
  {
    isSeededSample: true,
    tenant: {
      id: 'seed-tenant-arogya-heart',
      owner_user_id: 'seed-owner-1',
      clinic_name: 'Arogya Heart & Metabolic Clinic',
      city: 'Bengaluru',
      clinic_address: '2nd Floor, 100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038',
      country: 'IN',
      google_review_url: 'https://g.page/r/arogya-heart-indiranagar/review',
      ai_receptionist_enabled: true,
      created_at: '2026-01-12T08:30:00.000Z',
    },
    doctorProfile: {
      id: 'seed-doc-arjun-sharma',
      tenant_id: 'seed-tenant-arogya-heart',
      user_id: 'seed-owner-1',
      full_name: 'Dr. Arjun Sharma',
      public_slug: 'dr-arjun-sharma',
      qualifications: 'MBBS, MD (Internal Medicine), DM (Cardiology)',
      specialty: 'Cardiology',
      medical_registration_number: 'KMC-2018-48291',
      city: 'Bengaluru',
      clinic_address: '2nd Floor, 100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038',
      consultation_fee: 800,
      currency: 'INR',
      short_bio:
        'Preventive and clinical cardiologist focusing on hypertension management, lipid risk reduction, non-invasive cardiac evaluation, and long-term heart health for working adults.',
      include_in_directory: true,
      created_at: '2026-01-12T08:30:00.000Z',
    },
    schedules: [
      {
        id: 'seed-sched-arjun-mon',
        tenant_id: 'seed-tenant-arogya-heart',
        doctor_profile_id: 'seed-doc-arjun-sharma',
        day_of_week: 'Monday',
        start_time: '09:30',
        end_time: '17:30',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-arjun-tue',
        tenant_id: 'seed-tenant-arogya-heart',
        doctor_profile_id: 'seed-doc-arjun-sharma',
        day_of_week: 'Tuesday',
        start_time: '09:30',
        end_time: '17:30',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-arjun-wed',
        tenant_id: 'seed-tenant-arogya-heart',
        doctor_profile_id: 'seed-doc-arjun-sharma',
        day_of_week: 'Wednesday',
        start_time: '09:30',
        end_time: '17:30',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-arjun-thu',
        tenant_id: 'seed-tenant-arogya-heart',
        doctor_profile_id: 'seed-doc-arjun-sharma',
        day_of_week: 'Thursday',
        start_time: '09:30',
        end_time: '17:30',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-arjun-fri',
        tenant_id: 'seed-tenant-arogya-heart',
        doctor_profile_id: 'seed-doc-arjun-sharma',
        day_of_week: 'Friday',
        start_time: '09:30',
        end_time: '17:30',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-arjun-sat',
        tenant_id: 'seed-tenant-arogya-heart',
        doctor_profile_id: 'seed-doc-arjun-sharma',
        day_of_week: 'Saturday',
        start_time: '10:00',
        end_time: '14:00',
        slot_duration_minutes: 20,
        is_active: true,
      },
    ],
    knowledgeBase: {
      services: ['Preventive Cardiac Assessment', '12-Lead ECG', 'Hypertension & Lipid Follow-Up', '2D Echocardiography Review'],
      visitTypes: ['In-Clinic Consultation', 'Follow-Up Visit'],
      preVisitInstructions: 'Please bring your last 7 days of home blood-pressure readings and recent lipid profile or ECG reports.',
      insuranceNotes: 'Outpatient consultation receipts are provided for reimbursement; cashless OPD depends on insurer policy.',
    },
  },
  {
    isSeededSample: true,
    tenant: {
      id: 'seed-tenant-prana-endocrine',
      owner_user_id: 'seed-owner-2',
      clinic_name: 'Prana Endocrine & Diabetes Centre',
      city: 'Kochi',
      clinic_address: 'Suite 304, Avenue Central, Panampilly Nagar, Kochi 682036',
      country: 'IN',
      google_review_url: 'https://g.page/r/prana-endocrine-kochi/review',
      ai_receptionist_enabled: true,
      created_at: '2026-01-18T09:00:00.000Z',
    },
    doctorProfile: {
      id: 'seed-doc-meera-nair',
      tenant_id: 'seed-tenant-prana-endocrine',
      user_id: 'seed-owner-2',
      full_name: 'Dr. Meera Nair',
      public_slug: 'dr-meera-nair',
      qualifications: 'MBBS, MD (Medicine), DM (Endocrinology)',
      specialty: 'Endocrinology',
      medical_registration_number: 'TCMC-2016-31940',
      city: 'Kochi',
      clinic_address: 'Suite 304, Avenue Central, Panampilly Nagar, Kochi 682036',
      consultation_fee: 700,
      currency: 'INR',
      short_bio:
        'Consultant endocrinologist dedicated to structured thyroid care, Type 2 diabetes remission education, PCOS hormonal balance, and evidence-based metabolic nutrition.',
      include_in_directory: true,
      created_at: '2026-01-18T09:00:00.000Z',
    },
    schedules: [
      {
        id: 'seed-sched-meera-mon',
        tenant_id: 'seed-tenant-prana-endocrine',
        doctor_profile_id: 'seed-doc-meera-nair',
        day_of_week: 'Monday',
        start_time: '10:00',
        end_time: '17:00',
        slot_duration_minutes: 15,
        is_active: true,
      },
      {
        id: 'seed-sched-meera-tue',
        tenant_id: 'seed-tenant-prana-endocrine',
        doctor_profile_id: 'seed-doc-meera-nair',
        day_of_week: 'Tuesday',
        start_time: '10:00',
        end_time: '17:00',
        slot_duration_minutes: 15,
        is_active: true,
      },
      {
        id: 'seed-sched-meera-thu',
        tenant_id: 'seed-tenant-prana-endocrine',
        doctor_profile_id: 'seed-doc-meera-nair',
        day_of_week: 'Thursday',
        start_time: '10:00',
        end_time: '17:00',
        slot_duration_minutes: 15,
        is_active: true,
      },
      {
        id: 'seed-sched-meera-fri',
        tenant_id: 'seed-tenant-prana-endocrine',
        doctor_profile_id: 'seed-doc-meera-nair',
        day_of_week: 'Friday',
        start_time: '10:00',
        end_time: '17:00',
        slot_duration_minutes: 15,
        is_active: true,
      },
      {
        id: 'seed-sched-meera-sat',
        tenant_id: 'seed-tenant-prana-endocrine',
        doctor_profile_id: 'seed-doc-meera-nair',
        day_of_week: 'Saturday',
        start_time: '09:30',
        end_time: '13:30',
        slot_duration_minutes: 15,
        is_active: true,
      },
    ],
    knowledgeBase: {
      services: ['Diabetes & HbA1c Management', 'Thyroid Disorder Evaluation', 'PCOS & Metabolic Care', 'Continuous Glucose Monitor Review'],
      visitTypes: ['In-Clinic Consultation', 'Follow-Up Visit'],
      preVisitInstructions: 'Carry recent fasting blood sugar, HbA1c, and TSH reports taken within the past 3 months.',
      insuranceNotes: 'UPI, Card, and Cash accepted at reception with itemized GST-compliant consultation receipts.',
    },
  },
  {
    isSeededSample: true,
    tenant: {
      id: 'seed-tenant-sahyadri-ortho',
      owner_user_id: 'seed-owner-3',
      clinic_name: 'Sahyadri Joint & Spine Clinic',
      city: 'Mumbai',
      clinic_address: '402 Linking Road Medical Plaza, Bandra West, Mumbai 400050',
      country: 'IN',
      google_review_url: 'https://g.page/r/sahyadri-joint-bandra/review',
      ai_receptionist_enabled: true,
      created_at: '2026-01-24T10:15:00.000Z',
    },
    doctorProfile: {
      id: 'seed-doc-rohan-deshmukh',
      tenant_id: 'seed-tenant-sahyadri-ortho',
      user_id: 'seed-owner-3',
      full_name: 'Dr. Rohan Deshmukh',
      public_slug: 'dr-rohan-deshmukh',
      qualifications: 'MBBS, MS (Orthopedics), Fellowship in Sports Medicine',
      specialty: 'Orthopedics',
      medical_registration_number: 'MMC-2015-82411',
      city: 'Mumbai',
      clinic_address: '402 Linking Road Medical Plaza, Bandra West, Mumbai 400050',
      consultation_fee: 1200,
      currency: 'INR',
      short_bio:
        'Orthopedic and sports-injury specialist prioritizing conservative physiotherapy-first recovery for knee osteoarthritis, lower back strain, and runner shoulder/ligament injuries.',
      include_in_directory: true,
      created_at: '2026-01-24T10:15:00.000Z',
    },
    schedules: [
      {
        id: 'seed-sched-rohan-mon',
        tenant_id: 'seed-tenant-sahyadri-ortho',
        doctor_profile_id: 'seed-doc-rohan-deshmukh',
        day_of_week: 'Monday',
        start_time: '10:00',
        end_time: '18:00',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-rohan-tue',
        tenant_id: 'seed-tenant-sahyadri-ortho',
        doctor_profile_id: 'seed-doc-rohan-deshmukh',
        day_of_week: 'Tuesday',
        start_time: '10:00',
        end_time: '18:00',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-rohan-wed',
        tenant_id: 'seed-tenant-sahyadri-ortho',
        doctor_profile_id: 'seed-doc-rohan-deshmukh',
        day_of_week: 'Wednesday',
        start_time: '10:00',
        end_time: '18:00',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-rohan-thu',
        tenant_id: 'seed-tenant-sahyadri-ortho',
        doctor_profile_id: 'seed-doc-rohan-deshmukh',
        day_of_week: 'Thursday',
        start_time: '10:00',
        end_time: '18:00',
        slot_duration_minutes: 20,
        is_active: true,
      },
      {
        id: 'seed-sched-rohan-fri',
        tenant_id: 'seed-tenant-sahyadri-ortho',
        doctor_profile_id: 'seed-doc-rohan-deshmukh',
        day_of_week: 'Friday',
        start_time: '10:00',
        end_time: '18:00',
        slot_duration_minutes: 20,
        is_active: true,
      },
    ],
    knowledgeBase: {
      services: ['Knee & Joint Evaluation', 'Sports Ligament Rehab Guidance', 'Spine Posture & Disc Assessment', 'X-Ray & MRI Film Review'],
      visitTypes: ['In-Clinic Consultation', 'Follow-Up Visit'],
      preVisitInstructions: 'Wear comfortable clothing that allows easy joint examination and bring original X-ray or MRI films/CDs if available.',
      insuranceNotes: 'Consultation invoices include registration numbers for TPA outpatient reimbursement claims.',
    },
  },
];

export const SEEDED_PUBLISHED_ARTICLES: DoctorArticle[] = [
  {
    id: 'seed-art-bp-tracking',
    tenant_id: 'seed-tenant-arogya-heart',
    doctor_profile_id: 'seed-doc-arjun-sharma',
    doctor_name: 'Dr. Arjun Sharma',
    doctor_slug: 'dr-arjun-sharma',
    specialty: 'Cardiology',
    slug: 'seven-day-home-blood-pressure-log-bengaluru',
    title: 'How a 7-Day Home Blood Pressure Log Helps Safer Hypertension Care',
    meta_description:
      'Learn why a calm 7-day morning and evening blood pressure diary gives your cardiologist clearer clinical context than a single clinic reading.',
    region_compliance_profile: 'IN_NMC',
    country: 'India',
    city: 'Bengaluru',
    word_count: 685,
    reading_time_minutes: 4,
    intro:
      'A single blood pressure reading taken after commuting through city traffic rarely tells the full story. Keeping a simple seven-day log at home helps your physician distinguish white-coat spikes from sustained hypertension and make measured treatment adjustments.',
    sections: [
      {
        heading: 'Why Single Clinic Readings Can Mislead',
        paragraphs: [
          'Rushing to find parking, drinking morning coffee right before an appointment, or feeling tense in a clinic waiting room can temporarily elevate systolic pressure by 10 to 20 mmHg.',
          'When patients record calm morning and evening readings for one week before their follow-up, patterns become much easier to evaluate safely.',
        ],
        bullets: [
          'Rest quietly in a chair with back support for 5 minutes before pressing start.',
          'Keep your feet flat on the floor and rest your cuffed arm at heart level.',
          'Take two readings one minute apart and write both down without rounding.',
        ],
      },
      {
        heading: 'Daily Habits That Support Steadier Readings',
        paragraphs: [
          'Small, sustainable habits often create meaningful improvements alongside prescribed medication. Focus on reducing hidden sodium in restaurant gravies, pickles, and packaged snacks while aiming for 30 minutes of brisk walking most mornings.',
          'Never stop blood pressure medicines abruptly simply because readings look normal—normal numbers usually mean your current plan is working.',
        ],
      },
    ],
    when_to_see_doctor: {
      heading: 'When to See a Doctor Promptly',
      summary:
        'Schedule a routine review if your 7-day home average stays above 135/85 mmHg, and seek immediate emergency hospital care if high readings occur with any warning sign below.',
      red_flags: [
        'Chest pressure, tightness, or pain radiating to the arm or jaw',
        'Sudden shortness of breath at rest',
        'Slurred speech, facial droop, sudden weakness, or blurred vision',
      ],
    },
    faqs: [
      {
        question: 'Should I use a wrist monitor or an upper-arm cuff at home?',
        answer:
          'A validated upper-arm automatic cuff is generally more consistent and reliable than wrist devices for home tracking.',
      },
      {
        question: 'What time of day is most useful for logging readings in Bengaluru?',
        answer:
          'Log once in the morning before breakfast and morning medication, and once in the evening before dinner after sitting quietly.',
      },
      {
        question: 'Can I skip my morning tablet on the day of my clinic visit?',
        answer:
          'No. Take your prescribed medicines at their regular time unless your physician specifically advises otherwise.',
      },
    ],
    disclaimer:
      'This guide is provided strictly for patient education and does not replace an individualized in-person consultation with a qualified physician.',
    status: 'published',
    author_source: 'doctor',
    doctor_approved_at: '2026-02-04T09:15:00.000Z',
    doctor_approved_by: 'Dr. Arjun Sharma',
    created_at: '2026-02-04T09:15:00.000Z',
  },
  {
    id: 'seed-art-thyroid-testing',
    tenant_id: 'seed-tenant-prana-endocrine',
    doctor_profile_id: 'seed-doc-meera-nair',
    doctor_name: 'Dr. Meera Nair',
    doctor_slug: 'dr-meera-nair',
    specialty: 'Endocrinology',
    slug: 'understanding-tsh-thyroid-timing-kochi',
    title: 'Understanding Thyroid Timing: Taking Levothyroxine and Testing TSH Accurately',
    meta_description:
      'Practical patient education on spacing morning thyroid medication from coffee, calcium, and iron supplements for steady TSH control.',
    region_compliance_profile: 'IN_NMC',
    country: 'India',
    city: 'Kochi',
    word_count: 670,
    reading_time_minutes: 4,
    intro:
      'Many people taking daily thyroid hormone notice their TSH levels fluctuating even when they rarely miss a tablet. In everyday clinic practice, small absorption details—such as morning tea, iron tonics, or inconsistent dosing times—often explain those swings.',
    sections: [
      {
        heading: 'Simple Absorption Rules for Morning Thyroid Tablets',
        paragraphs: [
          'Levothyroxine absorbs most predictably in an empty stomach with plain water. Beverages like filter coffee, milk tea, and high-fiber breakfasts can bind part of the dose if taken too soon.',
        ],
        bullets: [
          'Take your tablet with plain water 45 to 60 minutes before tea, coffee, or breakfast.',
          'Keep calcium, iron, and multivitamin supplements at least 4 hours away from thyroid medication.',
          'Stick to the same formulation or brand unless your physician advises a supervised change.',
        ],
      },
      {
        heading: 'How Often Should TSH Be Rechecked?',
        paragraphs: [
          'After any dose change, the pituitary gland typically takes 6 to 8 weeks to settle at a new steady TSH level. Testing earlier than 6 weeks can give a premature picture.',
        ],
      },
    ],
    when_to_see_doctor: {
      heading: 'When to See an Endocrinologist',
      summary:
        'Book an evaluation if fatigue, unexplained weight changes, or irregular cycles persist, or right away if you notice any of these signs:',
      red_flags: [
        'Positive pregnancy test while on thyroid medication (dose review is needed early)',
        'Persistent rapid heartbeat, heat intolerance, or hand tremors',
        'Visible swelling in the front of the neck or difficulty swallowing',
      ],
    },
    faqs: [
      {
        question: 'Do I need to fast for a routine TSH blood test in Kochi?',
        answer:
          'Strict fasting is not always required for TSH alone, though morning blood draws at a consistent time of day make comparisons cleaner.',
      },
      {
        question: 'What if I forget my morning dose?',
        answer:
          'Check with your doctor on your clinic protocol; avoid doubling doses on your own without medical advice.',
      },
      {
        question: 'Can dietary changes replace thyroid medication?',
        answer:
          'Balanced nutrition supports overall metabolic health, but confirmed hypothyroidism requires clinically guided hormone replacement.',
      },
    ],
    disclaimer:
      'This educational resource is intended for general patient awareness and does not substitute for direct medical evaluation or prescription guidance.',
    status: 'published',
    author_source: 'seo_assistant',
    seo_assistant_notes: 'Structured around common Kochi outpatient TSH absorption FAQs and verified against IN_NMC neutral tone guidelines.',
    doctor_approved_at: '2026-02-11T11:40:00.000Z',
    doctor_approved_by: 'Dr. Meera Nair',
    created_at: '2026-02-11T11:40:00.000Z',
  },
  {
    id: 'seed-art-knee-desk-mobility',
    tenant_id: 'seed-tenant-sahyadri-ortho',
    doctor_profile_id: 'seed-doc-rohan-deshmukh',
    doctor_name: 'Dr. Rohan Deshmukh',
    doctor_slug: 'dr-rohan-deshmukh',
    specialty: 'Orthopedics',
    slug: 'protecting-knees-stairs-commuting-mumbai',
    title: 'Protecting Your Knees During Daily Stairs and Long Commutes: A Practical Guide',
    meta_description:
      'Evidence-based joint care habits, quadriceps strengthening principles, and red flags for adults experiencing early knee discomfort.',
    region_compliance_profile: 'IN_NMC',
    country: 'India',
    city: 'Mumbai',
    word_count: 660,
    reading_time_minutes: 4,
    intro:
      'Stiffness when standing up from a desk or mild aching while climbing stairs is one of the most frequent reasons working adults visit an orthopedic clinic. Early conservative care—focused on muscle support and load pacing—often preserves comfort and mobility.',
    sections: [
      {
        heading: 'Why Thigh Strength Protects the Knee Joint',
        paragraphs: [
          'Your quadriceps and hip stabilizer muscles act like shock absorbers with every step. When long desk hours weaken these muscles, extra mechanical load shifts directly onto the kneecap cartilage.',
        ],
        bullets: [
          'Break up prolonged sitting every 45 minutes with two minutes of gentle standing or walking.',
          'Favor supportive, cushioned footwear over flat worn-out soles during daily commutes.',
          'Build low-impact strength gradually—such as straight-leg raises and supervised cycling—rather than sudden high-impact sprints.',
        ],
      },
    ],
    when_to_see_doctor: {
      heading: 'When to See an Orthopedic Specialist',
      summary:
        'Seek an in-clinic orthopedic examination if discomfort lasts more than two weeks or if you experience any of the following symptoms:',
      red_flags: [
        'Visible joint swelling, warmth, or redness around the knee',
        'A sensation of the knee locking, catching, or giving way',
        'Inability to bear full body weight after a twist or fall',
      ],
    },
    faqs: [
      {
        question: 'Does knee cracking without pain mean arthritis?',
        answer:
          'Painless clicking or crepitus is often benign gas bubbles or tendon glide, whereas pain, swelling, or stiffness warrants evaluation.',
      },
      {
        question: 'Should I stop walking completely when my knee aches?',
        answer:
          'Complete rest can stiffen joints further; switching temporarily to shorter, flat-surface walks and discussing guided exercises with your doctor is usually preferable.',
      },
      {
        question: 'When is an MRI actually needed?',
        answer:
          'Many knee concerns can be assessed through clinical examination and standing X-rays first; MRI is reserved for suspected ligament or meniscus tears.',
      },
    ],
    disclaimer:
      'This article is for general health education only and does not replace an individualized orthopedic examination.',
    status: 'published',
    author_source: 'doctor',
    doctor_approved_at: '2026-02-19T14:20:00.000Z',
    doctor_approved_by: 'Dr. Rohan Deshmukh',
    created_at: '2026-02-19T14:20:00.000Z',
  },
];

export function getSeededDoctorBySlug(slug: string): DirectoryDoctorEntry | null {
  return SEEDED_DIRECTORY_DOCTORS.find((d) => d.doctorProfile.public_slug === slug) ?? null;
}

export function getSeededArticlesForTenant(tenantId: string): DoctorArticle[] {
  return SEEDED_PUBLISHED_ARTICLES.filter((a) => a.tenant_id === tenantId);
}
