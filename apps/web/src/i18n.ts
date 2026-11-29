// Light chrome-only i18n (DECISIONS #28): nav/buttons/headings. User content stays as entered.
export type Lang = "ar" | "en";
const dict: Record<string, { ar: string; en: string }> = {
  overview: { ar: "نظرة عامة", en: "Overview" }, groups: { ar: "المجموعات", en: "Groups" },
  sessions: { ar: "الحصص", en: "Sessions" }, students: { ar: "الطلاب", en: "Students" },
  assessments: { ar: "التقييمات", en: "Assessments" }, videos: { ar: "الفيديوهات", en: "Videos" },
  notifications: { ar: "الإشعارات", en: "Notifications" }, reports: { ar: "التقارير", en: "Reports" },
  settings: { ar: "الإعدادات", en: "Settings" }, home: { ar: "الرئيسية", en: "Home" },
  attendance: { ar: "الحضور", en: "Attendance" }, tasks: { ar: "مهامي", en: "My Tasks" },
  results: { ar: "نتائجي", en: "My Results" }, children: { ar: "أبنائي", en: "My Children" },
  logout: { ar: "تسجيل الخروج", en: "Log out" }, bank: { ar: "بنك الأسئلة", en: "Question Bank" },
  requests: { ar: "طلبات أولياء الأمور", en: "Parent Requests" }, audit: { ar: "سجل التدقيق", en: "Audit Log" },
};
export function t(lang: Lang, key: string): string { return dict[key]?.[lang] ?? key; }
