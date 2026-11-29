import { useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken, queueAnswer, flushQueue, ApiError } from "./api";
import { t, type Lang } from "./i18n";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const WEEKDAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const ATT_STATES: { v: string; ar: string; cls: string }[] = [
  { v: "present", ar: "حاضر", cls: "ok" }, { v: "absent", ar: "غائب", cls: "bad" },
  { v: "late", ar: "متأخر", cls: "warn" }, { v: "excused", ar: "بعذر", cls: "info" },
  { v: "not_recorded", ar: "لم يُسجَّل", cls: "muted" },
];
const attLabel = (s: string) => ATT_STATES.find((x) => x.v === s)?.ar || s;
const attCls = (s: string) => ATT_STATES.find((x) => x.v === s)?.cls || "muted";

function useApi<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string; reload: () => void } {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState("");
  const reload = useCallback(() => { fn().then(setData).catch((e: Error) => setError(e.message)); }, deps);
  useEffect(reload, [reload]);
  return { data, error, reload };
}
function Err({ msg }: { msg: string }) { return msg ? <div className="alert error">{msg}</div> : null; }
function Busy({ onClick, children, className }: Any) {
  const [b, setB] = useState(false);
  return <button className={className || "btn primary"} disabled={b} onClick={async (e) => { setB(true); try { await onClick(e); } finally { setB(false); } }}>{b ? "…" : children}</button>;
}

/* ============================== AUTH ============================== */
function AuthScreens({ onDone, inviteToken, resetToken }: { onDone: () => void; inviteToken?: string; resetToken?: string }) {
  const [mode, setMode] = useState<"login" | "teacher" | "parent" | "forgot">(inviteToken ? "teacher" : "login");
  const [f, setF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState(""); const [inviteInfo, setInviteInfo] = useState<Any>(null);
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  useEffect(() => { if (inviteToken) api("GET", `/api/invites/${inviteToken}`).then(setInviteInfo).catch((e: Error) => setMsg(e.message)); }, [inviteToken]);
  useEffect(() => { if (resetToken) setMode("forgot"); }, [resetToken]);

  async function submit() {
    setMsg("");
    try {
      if (inviteToken && inviteInfo?.kind === "guardian") {
        const r = await api<Any>("POST", `/api/invites/${inviteToken}`, { email: f.email, name: f.name, password: f.password });
        setToken(r.token); onDone(); return;
      }
      if (inviteToken) {
        const r = await api<Any>("POST", `/api/invites/${inviteToken}`, { name: f.name, username: f.username, password: f.password, birth_year: f.birth_year ? Number(f.birth_year) : undefined, stage: f.stage, guardian_email: f.guardian_email });
        setToken(r.token); onDone(); return;
      }
      if (resetToken) { await api("POST", "/api/auth/reset", { token: resetToken, password: f.password }); setMsg("تم تغيير كلمة المرور — سجّل دخولك الآن"); setMode("login"); return; }
      if (mode === "login") { const r = await api<Any>("POST", "/api/auth/login", { identifier: f.identifier, password: f.password }); setToken(r.token); onDone(); }
      if (mode === "teacher") { const r = await api<Any>("POST", "/api/auth/register-teacher", { email: f.email, name: f.name, password: f.password, workspace_name: f.workspace_name }); setToken(r.token); onDone(); }
      if (mode === "parent") { const r = await api<Any>("POST", "/api/auth/register-parent", { email: f.email, name: f.name, password: f.password }); setToken(r.token); onDone(); }
      if (mode === "forgot") { const r = await api<Any>("POST", "/api/auth/forgot", { email: f.email }); setMsg(r.dev_reset_token ? `رابط الاستعادة (وضع التطوير): #/reset/${r.dev_reset_token}` : "لو الإيميل مسجل، هيوصلك رابط الاستعادة"); }
    } catch (e) { setMsg(e instanceof ApiError ? e.message : "حدث خطأ"); }
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <h1>🎓 منصة الدروس الخاصة</h1>
        {inviteInfo && <div className="alert info">دعوة للانضمام إلى {inviteInfo.workspace_name}{inviteInfo.group_name ? ` — ${inviteInfo.group_name}` : ""} ({inviteInfo.kind === "guardian" ? "ولي أمر — تفعيل وموافقة" : "طالب"})</div>}
        <Err msg={msg} />
        {inviteToken ? (
          <>
            <label>الاسم<input value={f.name || ""} onChange={set("name")} /></label>
            {inviteInfo?.kind === "guardian"
              ? <label>البريد الإلكتروني<input value={f.email || ""} onChange={set("email")} /></label>
              : <>
                  <label>اسم المستخدم (للدخول)<input value={f.username || ""} onChange={set("username")} /></label>
                  <label>سنة الميلاد<input type="number" value={f.birth_year || ""} onChange={set("birth_year")} /></label>
                  <label>المرحلة الدراسية<input value={f.stage || ""} onChange={set("stage")} /></label>
                  <label>إيميل ولي الأمر (إلزامي لمن هم أقل من 15 سنة — للموافقة)<input value={f.guardian_email || ""} onChange={set("guardian_email")} /></label>
                </>}
            <label>كلمة المرور (8 أحرف على الأقل)<input type="password" value={f.password || ""} onChange={set("password")} /></label>
            <Busy onClick={submit}>تفعيل الحساب</Busy>
          </>
        ) : mode === "login" ? (
          <>
            <label>الإيميل (مدرس/ولي أمر) أو اسم المستخدم (طالب)<input value={f.identifier || ""} onChange={set("identifier")} /></label>
            <label>كلمة المرور<input type="password" value={f.password || ""} onChange={set("password")} /></label>
            <Busy onClick={submit}>تسجيل الدخول</Busy>
            <div className="auth-links">
              <button className="link" onClick={() => setMode("teacher")}>حساب مدرس جديد</button>
              <button className="link" onClick={() => setMode("parent")}>حساب ولي أمر جديد</button>
              <button className="link" onClick={() => setMode("forgot")}>نسيت كلمة المرور؟</button>
            </div>
            <div className="demo-box">حسابات تجريبية (بعد تشغيل الـ seed):<br />مدرس: teacher@demo.local / طالب: student1 / ولي أمر: parent@demo.local — كلمة المرور: Demo1234!</div>
          </>
        ) : mode === "forgot" ? (
          <>
            <label>البريد الإلكتروني<input value={f.email || ""} onChange={set("email")} /></label>
            <Busy onClick={submit}>إرسال رابط الاستعادة</Busy>
            <button className="link" onClick={() => setMode("login")}>رجوع للدخول</button>
          </>
        ) : (
          <>
            <label>الاسم<input value={f.name || ""} onChange={set("name")} /></label>
            <label>البريد الإلكتروني<input value={f.email || ""} onChange={set("email")} /></label>
            {mode === "teacher" && <label>اسم مساحة العمل (اختياري)<input value={f.workspace_name || ""} onChange={set("workspace_name")} /></label>}
            <label>كلمة المرور<input type="password" value={f.password || ""} onChange={set("password")} /></label>
            <Busy onClick={submit}>{mode === "teacher" ? "إنشاء حساب مدرس" : "إنشاء حساب ولي أمر"}</Busy>
            <button className="link" onClick={() => setMode("login")}>عندي حساب — دخول</button>
          </>
        )}
      </div>
    </div>
  );
}

/* ============================== NOTIFICATIONS ============================== */
function Notifications() {
  const { data, reload } = useApi(() => api<Any>("GET", "/api/notifications"), []);
  return <div>
    <h2>الإشعارات</h2>
    {(data?.notifications || []).map((n: Any) => (
      <div key={n.id} className={`card row ${n.read_at ? "dim" : ""}`}>
        <div><strong>{n.title}</strong><div className="muted">{n.body} · {String(n.created_at).slice(0, 16).replace("T", " ")}</div></div>
        {!n.read_at && <Busy className="btn small" onClick={async () => { await api("POST", `/api/notifications/${n.id}/read`); reload(); }}>تمت القراءة</Busy>}
      </div>))}
    {data && data.notifications.length === 0 && <p className="muted">لا توجد إشعارات.</p>}
  </div>;
}

/* ============================== TEACHER ============================== */
function TeacherApp({ wid, lang }: { wid: string; lang: Lang }) {
  const [tab, setTab] = useState("overview");
  const [groupId, setGroupId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [assessmentId, setAssessmentId] = useState<string | null>(null);
  const nav: [string, string][] = [["overview", "overview"], ["groups", "groups"], ["sessions", "sessions"], ["students", "students"], ["assessments", "assessments"], ["bank", "bank"], ["videos", "videos"], ["requests", "requests"], ["notifications", "notifications"], ["audit", "audit"], ["settings", "settings"]];
  return (
    <div className="layout">
      <aside className="sidebar">
        {nav.map(([k, key]) => <button key={k} className={tab === k ? "nav active" : "nav"} onClick={() => { setTab(k); setGroupId(null); setSessionId(null); setStudentId(null); setAssessmentId(null); }}>{t(lang, key)}</button>)}
      </aside>
      <main className="main">
        {sessionId ? <AttendancePage wid={wid} sessionId={sessionId} back={() => setSessionId(null)} />
          : groupId ? <GroupDetail wid={wid} groupId={groupId} back={() => setGroupId(null)} openSession={setSessionId} />
          : studentId ? <StudentDetail wid={wid} studentId={studentId} back={() => setStudentId(null)} />
          : assessmentId ? <AssessmentResults wid={wid} assessmentId={assessmentId} back={() => setAssessmentId(null)} />
          : tab === "overview" ? <TeacherOverview wid={wid} openSession={setSessionId} />
          : tab === "groups" ? <GroupsPage wid={wid} open={setGroupId} />
          : tab === "sessions" ? <SessionsPage wid={wid} openSession={setSessionId} />
          : tab === "students" ? <StudentsPage wid={wid} open={setStudentId} />
          : tab === "assessments" ? <AssessmentsPage wid={wid} openResults={setAssessmentId} />
          : tab === "bank" ? <QuestionBank wid={wid} />
          : tab === "videos" ? <TeacherVideos wid={wid} />
          : tab === "requests" ? <ParentRequests wid={wid} />
          : tab === "notifications" ? <Notifications />
          : tab === "audit" ? <AuditPage wid={wid} />
          : <TeacherSettings wid={wid} />}
      </main>
    </div>
  );
}

function TeacherOverview({ wid, openSession }: Any) {
  const rep = useApi(() => api<Any>("GET", `/api/ws/${wid}/reports/overview`), [wid]);
  const ses = useApi(() => api<Any>("GET", `/api/ws/${wid}/sessions?from=${new Date().toISOString().slice(0, 10)}&to=${new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)}`), [wid]);
  const r = rep.data || {};
  return <div>
    <h2>نظرة عامة</h2>
    <div className="kpis">
      <div className="kpi"><span>{r.active_groups ?? "—"}</span>مجموعات نشطة</div>
      <div className="kpi"><span>{r.active_students ?? "—"}</span>طلاب نشطون</div>
      <div className="kpi"><span>{r.attendance_rate ?? "—"}%</span>نسبة الحضور</div>
      <div className="kpi"><span>{r.assessment_completion ?? "—"}%</span>إكمال التقييمات</div>
      <div className="kpi star"><span>{r.weekly_active_groups_with_completed_attendance ?? "—"}</span>⭐ مجموعات نشطة هذا الأسبوع بحضور مكتمل (North Star)</div>
      <div className="kpi"><span>{r.lessons_conducted ?? "—"}</span>حصص منفذة</div>
    </div>
    <h3>حصص قادمة (7 أيام)</h3>
    {(ses.data?.sessions || []).slice(0, 10).map((s: Any) => (
      <div key={s.id} className="card row"><div><strong>{s.group_name}</strong><div className="muted">{s.date} · {s.start_time} — {s.end_time} · {s.status}</div></div>
        <button className="btn small" onClick={() => openSession(s.id)}>تسجيل الحضور</button></div>))}
  </div>;
}

function GroupsPage({ wid, open }: Any) {
  const { data, reload } = useApi(() => api<Any>("GET", `/api/ws/${wid}/groups`), [wid]);
  const [f, setF] = useState<Any>({ name: "", subject: "", stage: "", start_date: new Date().toISOString().slice(0, 10) });
  const [slots, setSlots] = useState<Any[]>([{ weekday: 6, start_time: "17:00", end_time: "19:00" }]);
  const [msg, setMsg] = useState("");
  return <div>
    <h2>المجموعات</h2><Err msg={msg} />
    {(data?.groups || []).map((g: Any) => (
      <div key={g.id} className="card row" onClick={() => open(g.id)} role="button">
        <div><strong>{g.name}</strong><div className="muted">{g.subject} · {g.stage} · {g.student_count} طالب · {(g.schedules || []).map((s: Any) => `${WEEKDAYS[s.weekday]} ${s.start_time}`).join("، ")}</div></div>
        <span className="badge info">فتح</span></div>))}
    <div className="card">
      <h3>مجموعة جديدة</h3>
      <div className="grid2">
        <label>الاسم<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>المادة<input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label>
        <label>المرحلة<input value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })} /></label>
        <label>تاريخ البداية<input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></label>
      </div>
      <h4>المواعيد الأسبوعية المتكررة</h4>
      {slots.map((s, i) => (
        <div key={i} className="grid3">
          <select value={s.weekday} onChange={(e) => { const c = [...slots]; c[i].weekday = Number(e.target.value); setSlots(c); }}>{WEEKDAYS.map((d, di) => <option key={di} value={di}>{d}</option>)}</select>
          <input type="time" value={s.start_time} onChange={(e) => { const c = [...slots]; c[i].start_time = e.target.value; setSlots(c); }} />
          <input type="time" value={s.end_time} onChange={(e) => { const c = [...slots]; c[i].end_time = e.target.value; setSlots(c); }} />
        </div>))}
      <button className="btn small" onClick={() => setSlots([...slots, { weekday: 2, start_time: "17:00", end_time: "19:00" }])}>+ موعد آخر</button>
      <div><Busy onClick={async () => { setMsg(""); try { await api("POST", `/api/ws/${wid}/groups`, { ...f, schedules: slots }); setF({ ...f, name: "" }); reload(); } catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); } }}>إنشاء المجموعة وتوليد الحصص</Busy></div>
      <p className="muted">سيتم توليد حصص مستقلة لـ 8 أسابيع، وإنشاء تذكير لكل حصة قبلها بيوم.</p>
    </div>
  </div>;
}

function GroupDetail({ wid, groupId, back, openSession }: Any) {
  const { data, reload } = useApi(() => api<Any>("GET", `/api/ws/${wid}/groups/${groupId}`), [groupId]);
  const [invite, setInvite] = useState(""); const [nf, setNf] = useState<Any>({ name: "", username: "", password: "" }); const [msg, setMsg] = useState("");
  const g = data?.group; if (!g) return <p>جارٍ التحميل…</p>;
  return <div>
    <button className="link" onClick={back}>→ رجوع للمجموعات</button>
    <h2>{g.name}</h2><Err msg={msg} />
    <p className="muted">{g.subject} · {g.stage} · المواعيد: {(g.schedules || []).map((s: Any) => `${WEEKDAYS[s.weekday]} ${s.start_time}–${s.end_time}`).join("، ")}</p>
    <h3>الطلاب ({g.students.length})</h3>
    {g.students.map((s: Any) => (
      <div key={s.id} className="card row"><div><strong>{s.name}</strong> <span className="muted">@{s.username} · كود ربط ولي الأمر: {s.link_code}</span></div>
        <span>
          {s.consent_status === "pending" && <span className="badge warn">موافقة ولي الأمر معلّقة</span>}
          {s.status === "pending_approval" && <Busy className="btn small" onClick={async () => { await api("POST", `/api/ws/${wid}/groups/${groupId}/students/${s.id}/approve`); reload(); }}>موافقة على الانضمام</Busy>}
          <span className={`badge ${s.status === "active" ? "ok" : "muted"}`}>{s.status}</span>
        </span></div>))}
    <div className="card"><h4>رابط دعوة للطلاب</h4>
      <Busy className="btn small primary" onClick={async () => { const r = await api<Any>("POST", `/api/ws/${wid}/groups/${groupId}/invites`, {}); setInvite(`${location.origin}${location.pathname}#/invite/${r.token}`); }}>إنشاء رابط دعوة (صالح 7 أيام)</Busy>
      {invite && <div className="invite-box"><code>{invite}</code><button className="btn small" onClick={() => navigator.clipboard?.writeText(invite)}>نسخ</button><div className="muted">يظهر الرابط مرة واحدة عند الإنشاء.</div></div>}
    </div>
    <div className="card"><h4>إضافة طالب مباشرة (اسم مستخدم + كلمة مرور مؤقتة)</h4>
      <div className="grid3">
        <input placeholder="الاسم" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} />
        <input placeholder="username" value={nf.username} onChange={(e) => setNf({ ...nf, username: e.target.value })} />
        <input placeholder="كلمة مرور مؤقتة" value={nf.password} onChange={(e) => setNf({ ...nf, password: e.target.value })} />
      </div>
      <Busy className="btn small" onClick={async () => { setMsg(""); try { await api("POST", `/api/ws/${wid}/groups/${groupId}/students`, nf); setNf({ name: "", username: "", password: "" }); reload(); } catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); } }}>إضافة</Busy>
    </div>
    <h3>الحصص</h3>
    {g.sessions.map((s: Any) => (
      <div key={s.id} className="card row"><div>{s.date} · {s.start_time} <span className={`badge ${s.status === "cancelled" ? "bad" : s.status === "conducted" ? "ok" : "muted"}`}>{s.status}</span>{s.attendance_submitted ? <span className="badge info">الحضور معتمد</span> : null}</div>
        <span>
          {s.status === "scheduled" && <><button className="btn small" onClick={() => openSession(s.id)}>الحضور</button>
            <Busy className="btn small danger" onClick={async () => { await api("POST", `/api/ws/${wid}/sessions/${s.id}/cancel`); reload(); }}>إلغاء</Busy>
            <Busy className="btn small" onClick={async () => { const nd = prompt("تاريخ الحصة الجديدة (YYYY-MM-DD)"); if (nd) { await api("POST", `/api/ws/${wid}/sessions/${s.id}/postpone`, { new_date: nd }); reload(); } }}>تأجيل</Busy></>}
        </span></div>))}
  </div>;
}

function SessionsPage({ wid, openSession }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/ws/${wid}/sessions?from=${new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)}&to=${new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10)}`), [wid]);
  return <div><h2>الحصص (منذ أسبوع وحتى 3 أسابيع)</h2>
    {(data?.sessions || []).map((s: Any) => (
      <div key={s.id} className="card row"><div><strong>{s.group_name}</strong><div className="muted">{s.date} · {s.start_time} · {s.status}</div></div>
        {s.status === "scheduled" && <button className="btn small" onClick={() => openSession(s.id)}>تسجيل الحضور</button>}</div>))}
  </div>;
}

function AttendancePage({ wid, sessionId, back }: Any) {
  const { data, reload } = useApi(() => api<Any>("GET", `/api/ws/${wid}/sessions/${sessionId}`), [sessionId]);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [visitors, setVisitors] = useState<Any[]>([]);
  const [msg, setMsg] = useState(""); const [reason, setReason] = useState("");
  const allStudents = useApi(() => api<Any>("GET", `/api/ws/${wid}/students`), [wid]);
  useEffect(() => { if (data) { const m: Record<string, string> = {}; for (const r of data.roster) m[r.id] = r.status; setMarks(m); } }, [data]);
  if (!data) return <p>جارٍ التحميل…</p>;
  const rosterIds = new Set(data.roster.map((r: Any) => r.id));
  const visitorCandidates = (allStudents.data?.students || []).filter((s: Any) => !rosterIds.has(s.id));
  async function submit() {
    setMsg("");
    const records = [...data.roster.map((r: Any) => ({ student_user_id: r.id, status: marks[r.id] || "not_recorded", is_visitor: !!r.is_visitor })),
      ...visitors.map((v: Any) => ({ student_user_id: v.id, status: marks[v.id] || "present", is_visitor: true }))];
    try { await api("POST", `/api/ws/${wid}/sessions/${sessionId}/attendance`, { records, reason: reason || undefined }); setMsg("تم اعتماد الحضور ✓"); reload(); }
    catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); }
  }
  const row = (r: Any) => (
    <div key={r.id} className="card row"><div><strong>{r.name}</strong> {r.is_visitor ? <span className="badge info">زائر من مجموعة أخرى</span> : null}</div>
      <div className="att-btns">{ATT_STATES.map((s) => <button key={s.v} className={`chip ${marks[r.id] === s.v ? "sel " + s.cls : ""}`} onClick={() => setMarks({ ...marks, [r.id]: s.v })}>{s.ar}</button>)}</div></div>);
  return <div>
    <button className="link" onClick={back}>→ رجوع</button>
    <h2>حضور حصة {data.session.date} · {data.session.start_time}</h2><Err msg={msg.startsWith("تم") ? "" : msg} />
    {msg.startsWith("تم") && <div className="alert info">{msg}</div>}
    <Busy className="btn small" onClick={async () => { const m: Record<string, string> = { ...marks }; for (const r of data.roster) m[r.id] = "present"; setMarks(m); }}>✓ الكل حاضر (Mark All Present)</Busy>
    {data.roster.map(row)}{visitors.map(row)}
    {visitorCandidates.length > 0 && <div className="card"><h4>إضافة طالب زائر من مجموعة أخرى</h4>
      <select id="visitorSel">{visitorCandidates.map((s: Any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <button className="btn small" onClick={() => { const sel = document.getElementById("visitorSel") as HTMLSelectElement; const v = visitorCandidates.find((s: Any) => s.id === sel.value); if (v) setVisitors([...visitors, v]); }}>إضافة زائر</button></div>}
    {data.session.attendance_submitted ? <label>سبب التعديل (إلزامي عند تعديل حضور معتمد)<input value={reason} onChange={(e) => setReason(e.target.value)} /></label> : null}
    <Busy onClick={submit}>اعتماد الحضور</Busy>
  </div>;
}

function StudentsPage({ wid, open }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/ws/${wid}/students`), [wid]);
  return <div><h2>الطلاب</h2>
    {(data?.students || []).map((s: Any) => (
      <div key={s.id} className="card row" onClick={() => open(s.id)} role="button"><div><strong>{s.name}</strong><div className="muted">@{s.username} · {s.stage || ""}</div></div>
        {s.consent_status === "pending" && <span className="badge warn">موافقة معلّقة</span>}</div>))}
  </div>;
}

function StudentDetail({ wid, studentId, back }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/ws/${wid}/students/${studentId}`), [studentId]);
  if (!data) return <p>جارٍ التحميل…</p>;
  return <div>
    <button className="link" onClick={back}>→ رجوع</button>
    <h2>{data.student.name} — ملف الطالب 360</h2>
    <p className="muted">@{data.student.username} · كود ربط ولي الأمر: <strong>{data.student.link_code}</strong> · نسبة الحضور: {data.attendance_rate ?? "—"}%</p>
    <h3>المجموعات</h3>{data.groups.map((g: Any) => <div key={g.id} className="card row"><span>{g.name}</span><span className="badge muted">{g.status} · من {String(g.started_at).slice(0, 10)}</span></div>)}
    <h3>سجل الحضور</h3>{data.attendance.slice(0, 15).map((a: Any, i: number) => <div key={i} className="card row"><span>{a.date} · {a.group_name}</span><span className={`badge ${attCls(a.status)}`}>{attLabel(a.status)}</span></div>)}
    <h3>النتائج</h3>{data.results.map((r: Any, i: number) => <div key={i} className="card row"><span>{r.title}</span><span className={`badge ${r.passed ? "ok" : "bad"}`}>{r.score}/{r.max_score}</span></div>)}
  </div>;
}

/* ============================== TEACHER: ASSESSMENTS ============================== */
function AssessmentsPage({ wid, openResults }: Any) {
  const { data, reload } = useApi(() => api<Any>("GET", `/api/ws/${wid}/assessments`), [wid]);
  const groups = useApi(() => api<Any>("GET", `/api/ws/${wid}/groups`), [wid]);
  const bank = useApi(() => api<Any>("GET", `/api/ws/${wid}/question-bank`), [wid]);
  const [f, setF] = useState<Any>({ title: "", subject: "", duration_minutes: 10, deadline_at: "", pass_score: 50 });
  const [qs, setQs] = useState<Any[]>([{ text: "", explanation: "", points: 1, options: [{ text: "", is_correct: true }, { text: "", is_correct: false }] }]);
  const [assignTo, setAssignTo] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const setQ = (i: number, k: string, v: Any) => { const c = [...qs]; c[i] = { ...c[i], [k]: v }; setQs(c); };
  const setO = (i: number, j: number, k: string, v: Any) => { const c = [...qs]; const o = [...c[i].options]; o[j] = { ...o[j], [k]: v }; c[i] = { ...c[i], options: o }; setQs(c); };
  return <div>
    <h2>التقييمات</h2><Err msg={msg} />
    {(data?.assessments || []).map((a: Any) => (
      <div key={a.id} className="card row"><div><strong>{a.title}</strong><div className="muted">{a.subject} · {a.duration_minutes} دقيقة · آخر موعد للبدء: {String(a.deadline_at).slice(0, 16).replace("T", " ")} · إسنادات: {a.assignment_count}</div></div>
        <span>
          <select value={assignTo[a.id] || ""} onChange={(e) => setAssignTo({ ...assignTo, [a.id]: e.target.value })}>
            <option value="">اختر مجموعة للإسناد…</option>{(groups.data?.groups || []).map((g: Any) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <Busy className="btn small" onClick={async () => { if (!assignTo[a.id]) { setMsg("اختر مجموعة أولًا"); return; } try { const r = await api<Any>("POST", `/api/ws/${wid}/assessments/${a.id}/assign`, { group_id: assignTo[a.id] }); setMsg(`تم الإسناد إلى ${r.students} طالب (مع لقطة ثابتة من الأسئلة)`); reload(); } catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); } }}>إسناد</Busy>
          <button className="btn small" onClick={() => openResults(a.id)}>النتائج والإحصائيات</button>
        </span></div>))}
    <div className="card">
      <h3>تقييم جديد (MCQ)</h3>
      <div className="grid2">
        <label>العنوان<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label>المادة<input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label>
        <label>المدة بعد البدء (دقيقة)<input type="number" value={f.duration_minutes} onChange={(e) => setF({ ...f, duration_minutes: Number(e.target.value) })} /></label>
        <label>آخر موعد لبدء المحاولة<input type="datetime-local" value={f.deadline_at} onChange={(e) => setF({ ...f, deadline_at: e.target.value })} /></label>
        <label>درجة النجاح %<input type="number" value={f.pass_score} onChange={(e) => setF({ ...f, pass_score: Number(e.target.value) })} /></label>
      </div>
      <p className="muted">الفرق مهم: «آخر موعد» هو آخر وقت يبدأ فيه الطالب، و«المدة» هي وقت الحل بعد الضغط على ابدأ — والتصحيح والمؤقّت عند السيرفر فقط.</p>
      {qs.map((q, i) => (
        <div key={i} className="qbox">
          <input placeholder={`نص السؤال ${i + 1}`} value={q.text} onChange={(e) => setQ(i, "text", e.target.value)} />
          <input placeholder="تفسير الإجابة الصحيحة (اختياري)" value={q.explanation} onChange={(e) => setQ(i, "explanation", e.target.value)} />
          <label>النقاط<input type="number" value={q.points} onChange={(e) => setQ(i, "points", Number(e.target.value))} /></label>
          {q.options.map((o: Any, j: number) => (
            <div key={j} className="optrow">
              <input type="radio" name={`correct-${i}`} checked={!!o.is_correct} onChange={() => { const c = [...qs]; c[i].options = c[i].options.map((x: Any, xj: number) => ({ ...x, is_correct: xj === j })); setQs(c); }} />
              <input placeholder={`اختيار ${j + 1}`} value={o.text} onChange={(e) => setO(i, j, "text", e.target.value)} />
            </div>))}
          <button className="btn small" onClick={() => { const c = [...qs]; c[i].options = [...c[i].options, { text: "", is_correct: false }]; setQs(c); }}>+ اختيار</button>
        </div>))}
      <button className="btn small" onClick={() => setQs([...qs, { text: "", explanation: "", points: 1, options: [{ text: "", is_correct: true }, { text: "", is_correct: false }] }])}>+ سؤال</button>
      {(bank.data?.items || []).length > 0 && <div><h4>أو أضف من بنك الأسئلة:</h4>
        {(bank.data?.items || []).map((b: Any) => <button key={b.id} className="btn small" onClick={() => setQs([...qs, { text: b.text, explanation: b.explanation, points: 1, bank_item_id: b.id, options: b.options.map((o: Any) => ({ text: o.text, is_correct: !!o.is_correct })) }])}>+ {b.text.slice(0, 40)}</button>)}
      </div>}
      <div><Busy onClick={async () => { setMsg(""); try { await api("POST", `/api/ws/${wid}/assessments`, { ...f, deadline_at: new Date(f.deadline_at).toISOString(), questions: qs }); setMsg("تم إنشاء التقييم ✓"); reload(); } catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); } }}>حفظ التقييم</Busy></div>
    </div>
  </div>;
}

function AssessmentResults({ wid, assessmentId, back }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/ws/${wid}/assessments/${assessmentId}/results`), [assessmentId]);
  if (!data) return <p>جارٍ التحميل…</p>;
  return <div>
    <button className="link" onClick={back}>→ رجوع</button>
    <h2>نتائج: {data.assessment.title}</h2>
    {data.attempts.map((a: Any) => (
      <div key={a.id} className="card row"><span>{a.student_name}</span>
        <span className={`badge ${a.status === "graded" ? (a.passed ? "ok" : "bad") : "muted"}`}>{a.status}{a.status === "graded" ? ` · ${a.score}/${a.max_score}` : ""}</span></div>))}
    <h3>إحصائيات كل سؤال</h3>
    {data.per_question.map((q: Any) => (
      <div key={q.question_id} className="card"><strong>{q.text}</strong>
        <div className="muted">أجاب {q.answered} طالب · توزيع الاختيارات: {Object.entries(q.option_counts).map(([k, v]) => `${v}× اختيار`).join("، ") || "—"}</div></div>))}
  </div>;
}

function QuestionBank({ wid }: Any) {
  const { data, reload } = useApi(() => api<Any>("GET", `/api/ws/${wid}/question-bank`), [wid]);
  const [f, setF] = useState<Any>({ text: "", explanation: "", o1: "", o2: "", correct: 0 });
  return <div><h2>بنك الأسئلة</h2>
    {(data?.items || []).map((b: Any) => <div key={b.id} className="card"><strong>{b.text}</strong><div className="muted">{b.options.map((o: Any) => `${o.is_correct ? "✓" : "•"} ${o.text}`).join(" · ")}</div></div>)}
    <div className="card"><h3>سؤال جديد للبنك</h3>
      <input placeholder="نص السؤال" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
      <input placeholder="اختيار 1" value={f.o1} onChange={(e) => setF({ ...f, o1: e.target.value })} />
      <input placeholder="اختيار 2" value={f.o2} onChange={(e) => setF({ ...f, o2: e.target.value })} />
      <label>الصحيح: <select value={f.correct} onChange={(e) => setF({ ...f, correct: Number(e.target.value) })}><option value={0}>اختيار 1</option><option value={1}>اختيار 2</option></select></label>
      <input placeholder="تفسير (اختياري)" value={f.explanation} onChange={(e) => setF({ ...f, explanation: e.target.value })} />
      <Busy onClick={async () => { await api("POST", `/api/ws/${wid}/question-bank`, { text: f.text, explanation: f.explanation, options: [{ text: f.o1, is_correct: f.correct === 0 }, { text: f.o2, is_correct: f.correct === 1 }] }); setF({ text: "", explanation: "", o1: "", o2: "", correct: 0 }); reload(); }}>حفظ في البنك</Busy>
    </div></div>;
}

function TeacherVideos({ wid }: Any) {
  const { data, reload } = useApi(() => api<Any>("GET", `/api/ws/${wid}/videos`), [wid]);
  const groups = useApi(() => api<Any>("GET", `/api/ws/${wid}/groups`), [wid]);
  const [f, setF] = useState<Any>({ title: "", youtube_url: "", group_id: "", expires_at: "" });
  const [msg, setMsg] = useState("");
  return <div><h2>الفيديوهات (YouTube غير مدرج)</h2><Err msg={msg} />
    <div className="alert info">الفيديو غير المدرج يقدر أي حد معاه الرابط يشوفه ويشاركه — التقدم المسجل مؤشر تقريبي للتفاعل، مش إثبات مشاهدة أو تركيز. انتهاء الإتاحة هنا يوقف الوصول داخل التطبيق فقط، ولا يحذف الفيديو من YouTube.</div>
    {(data?.videos || []).map((v: Any) => (
      <div key={v.id} className="card"><strong>{v.title}</strong><div className="muted">YouTube: {v.youtube_id} · ينتهي داخل التطبيق: {v.expires_at ? String(v.expires_at).slice(0, 10) : "—"}</div>
        {(v.progress || []).map((p: Any) => <div key={p.student_user_id} className="muted">{p.name}: شاهد {p.percent_max}%</div>)}</div>))}
    <div className="card"><h3>فيديو جديد</h3>
      <div className="grid2">
        <label>العنوان<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label>رابط YouTube<input value={f.youtube_url} onChange={(e) => setF({ ...f, youtube_url: e.target.value })} /></label>
        <label>إسناد لمجموعة<select value={f.group_id} onChange={(e) => setF({ ...f, group_id: e.target.value })}><option value="">—</option>{(groups.data?.groups || []).map((g: Any) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        <label>انتهاء الإتاحة داخل التطبيق<input type="date" value={f.expires_at} onChange={(e) => setF({ ...f, expires_at: e.target.value })} /></label>
      </div>
      <Busy onClick={async () => { setMsg(""); try { await api("POST", `/api/ws/${wid}/videos`, { title: f.title, youtube_url: f.youtube_url, group_ids: f.group_id ? [f.group_id] : [], expires_at: f.expires_at || null }); reload(); } catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); } }}>إضافة الفيديو</Busy>
    </div></div>;
}

function ParentRequests({ wid }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/ws/${wid}/parent-requests`), [wid]);
  return <div><h2>طلبات وتوضيحات أولياء الأمور</h2>
    {(data?.requests || []).map((r: Any) => (
      <div key={r.id} className="card"><strong>{r.guardian_name}</strong> عن <strong>{r.student_name}</strong>
        <span className="badge info">{r.type === "correction_request" ? "طلب مراجعة حضور" : "توضيح غياب"}</span>
        <div>{r.message}</div><div className="muted">{String(r.created_at).slice(0, 16).replace("T", " ")}</div></div>))}
    {data && data.requests.length === 0 && <p className="muted">لا توجد طلبات.</p>}
  </div>;
}

function AuditPage({ wid }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/ws/${wid}/audit`), [wid]);
  return <div><h2>سجل التدقيق</h2>
    {(data?.audit || []).map((a: Any) => <div key={a.id} className="card row"><span>{a.action}</span><span className="muted">{String(a.created_at).slice(0, 16).replace("T", " ")}</span></div>)}
  </div>;
}

function TeacherSettings({ wid }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/ws/${wid}`), [wid]);
  const [f, setF] = useState<Any>({ reminder_time: "13:00", manual_approval: false });
  useEffect(() => { if (data?.workspace) setF({ reminder_time: data.workspace.reminder_time, manual_approval: !!data.workspace.manual_approval }); }, [data]);
  const [msg, setMsg] = useState("");
  return <div><h2>إعدادات مساحة العمل</h2>{msg && <div className="alert info">{msg}</div>}
    <div className="card">
      <label>وقت تذكير الحصص (اليوم السابق، بتوقيت القاهرة)<input type="time" value={f.reminder_time} onChange={(e) => setF({ ...f, reminder_time: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={!!f.manual_approval} onChange={(e) => setF({ ...f, manual_approval: e.target.checked })} /> الموافقة اليدوية على انضمام الطلاب عبر روابط الدعوة</label>
      <Busy onClick={async () => { await api("PUT", `/api/ws/${wid}/settings`, f); setMsg("تم الحفظ ✓"); }}>حفظ الإعدادات</Busy>
    </div></div>;
}

/* ============================== STUDENT ============================== */
function StudentApp({ lang }: { lang: Lang }) {
  const [tab, setTab] = useState("home");
  const [attemptFor, setAttemptFor] = useState<string | null>(null);
  const nav: [string, string][] = [["home", "home"], ["assessments", "assessments"], ["videos", "videos"], ["attendance", "attendance"], ["notifications", "notifications"]];
  return (
    <div className="layout">
      <aside className="sidebar">{nav.map(([k, key]) => <button key={k} className={tab === k ? "nav active" : "nav"} onClick={() => { setTab(k); setAttemptFor(null); }}>{t(lang, key)}</button>)}</aside>
      <main className="main">
        {attemptFor ? <AttemptPage assignmentId={attemptFor} back={() => setAttemptFor(null)} />
          : tab === "home" ? <StudentHome openAttempt={setAttemptFor} />
          : tab === "assessments" ? <StudentAssessments openAttempt={setAttemptFor} />
          : tab === "videos" ? <StudentVideos />
          : tab === "attendance" ? <StudentAttendance />
          : <Notifications />}
      </main>
    </div>
  );
}

function StudentHome({ openAttempt }: Any) {
  const { data } = useApi(() => api<Any>("GET", "/api/student/home"), []);
  return <div><h2>أهلًا بك 👋</h2>
    <h3>مهامي المطلوبة</h3>
    {(data?.pending_tasks || []).map((tk: Any) => (
      <div key={tk.assignment_id} className="card row"><div><strong>{tk.title}</strong><div className="muted">آخر موعد للبدء: {String(tk.deadline_at).slice(0, 16).replace("T", " ")} · الحالة: {tk.status}</div></div>
        <button className="btn small primary" onClick={() => openAttempt(tk.assignment_id)}>ابدأ / أكمل</button></div>))}
    {data && data.pending_tasks.length === 0 && <p className="muted">لا مهام معلّقة — أحسنت!</p>}
    <h3>حصصي القادمة</h3>
    {(data?.upcoming_sessions || []).map((s: Any) => <div key={s.id} className="card row"><span>{s.group_name}</span><span className="muted">{s.date} · {s.start_time}</span></div>)}
    <h3>فيديوهات جديدة</h3>
    {(data?.new_videos || []).map((v: Any) => <div key={v.id} className="card row"><span>{v.title}</span><span className="badge info">جديد</span></div>)}
  </div>;
}

function StudentAssessments({ openAttempt }: Any) {
  const { data } = useApi(() => api<Any>("GET", "/api/student/assessments"), []);
  return <div><h2>تقييماتي ونتائجي</h2>
    {(data?.assignments || []).map((a: Any) => (
      <div key={a.assignment_id} className="card row"><div><strong>{a.title}</strong><div className="muted">{a.subject} · {a.duration_minutes} دقيقة · الحالة: {a.status}</div></div>
        {a.status === "graded" ? <span className={`badge ${a.passed ? "ok" : "bad"}`}>{a.score}/{a.max_score} {a.passed ? "ناجح" : "راسب"}</span>
          : <button className="btn small primary" onClick={() => openAttempt(a.assignment_id)}>فتح</button>}</div>))}
  </div>;
}

function AttemptPage({ assignmentId, back }: Any) {
  const [state, setState] = useState<Any>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Any>(null);
  const [msg, setMsg] = useState(""); const [remain, setRemain] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const start = useCallback(async () => {
    try {
      await api("POST", `/api/student/assignments/${assignmentId}/view`);
      const r = await api<Any>("POST", `/api/student/assignments/${assignmentId}/start`);
      await flushQueue();
      const full = await api<Any>("GET", `/api/student/attempts/${r.attempt_id}`);
      setState(full); setAnswers(full.saved_answers || {});
    } catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); }
  }, [assignmentId]);
  useEffect(() => { void start(); }, [start]);
  useEffect(() => {
    if (!state?.attempt?.expires_at || result) return;
    const tick = () => {
      const ms = new Date(state.attempt.expires_at).getTime() - Date.now();
      if (ms <= 0) { setRemain("انتهى الوقت"); void submit(true); return; }
      const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
      setRemain(`${m}:${String(s).padStart(2, "0")}`);
    };
    tick(); pollRef.current = setInterval(tick, 1000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [state, result]);

  async function choose(qid: string, oid: string) {
    setAnswers({ ...answers, [qid]: oid });
    queueAnswer({ attemptId: state.attempt.id, questionId: qid, optionId: oid }); // local save first
    void flushQueue(); // then sync (offline-tolerant)
  }
  async function submit(auto = false) {
    await flushQueue();
    try { const r = await api<Any>("POST", `/api/student/attempts/${state.attempt.id}/submit`); setResult(r); if (auto) setMsg("انتهى الوقت — تم تسليم إجاباتك المحفوظة وتصحيحها"); }
    catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); }
  }
  if (result) return <div>
    <button className="link" onClick={back}>→ رجوع</button>
    <h2>النتيجة: {result.score}/{result.max_score} — {result.passed ? "ناجح 🎉" : "لم تنجح هذه المرة"}</h2>
    {msg && <div className="alert info">{msg}</div>}
    {(result.review || []).map((p: Any) => (
      <div key={p.questionId} className={`card ${p.correct ? "ok-border" : "bad-border"}`}>
        <div>{p.correct ? "✓ صح" : "✗ خطأ"}</div>{p.explanation && <div className="muted">التفسير: {p.explanation}</div>}</div>))}
  </div>;
  if (!state) return <div><button className="link" onClick={back}>→ رجوع</button><Err msg={msg} /><p>جارٍ بدء المحاولة…</p></div>;
  return <div>
    <button className="link" onClick={back}>→ رجوع (تقدر ترجع تكمل — إجاباتك محفوظة)</button>
    <div className="timer">⏱ الوقت المتبقي: {remain}</div>
    <Err msg={msg} />
    {state.questions.map((q: Any, i: number) => (
      <div key={q.id} className="card">
        <strong>{i + 1}. {q.text}</strong> <span className="muted">({q.points} نقطة)</span>
        {q.options.map((o: Any) => (
          <label key={o.id} className="optrow"><input type="radio" name={q.id} checked={answers[q.id] === o.id} onChange={() => choose(q.id, o.id)} /> {o.text}</label>))}
        {answers[q.id] && <div className="muted">محفوظة ✓ (تُحفظ محليًا وتتزامن تلقائيًا)</div>}
      </div>))}
    <Busy onClick={() => submit(false)}>تسليم الامتحان</Busy>
  </div>;
}

declare global { interface Window { YT: Any; onYouTubeIframeAPIReady: () => void } }
function StudentVideos() {
  const { data } = useApi(() => api<Any>("GET", "/api/student/videos"), []);
  const [active, setActive] = useState<Any>(null);
  const playerRef = useRef<Any>(null); const sentRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (!active) return;
    sentRef.current = new Set();
    void api("POST", `/api/student/videos/${active.id}/progress`, { type: "opened", percent: 0 });
    const mount = () => {
      playerRef.current = new window.YT.Player("yt-player", {
        videoId: active.youtube_id, width: "100%", height: "360",
        events: { onStateChange: (e: Any) => { if (e.data === 1) void api("POST", `/api/student/videos/${active.id}/progress`, { type: "started", percent: 0 }); } },
      });
      const iv = setInterval(() => {
        try {
          const p = playerRef.current; if (!p?.getCurrentTime) return;
          const pct = Math.floor((p.getCurrentTime() / p.getDuration()) * 100);
          for (const m of [25, 50, 75, 100]) if (pct >= m && !sentRef.current.has(m)) {
            sentRef.current.add(m);
            void api("POST", `/api/student/videos/${active.id}/progress`, { type: m === 100 ? "completed" : "progress", percent: m, seconds: p.getCurrentTime() });
          }
        } catch { /* player not ready */ }
      }, 5000);
      playerRef.current.__iv = iv;
    };
    if (window.YT?.Player) mount();
    else {
      const tag = document.createElement("script"); tag.src = "https://www.youtube.com/iframe_api"; document.body.appendChild(tag);
      window.onYouTubeIframeAPIReady = mount;
    }
    return () => { try { clearInterval(playerRef.current?.__iv); playerRef.current?.destroy?.(); } catch { /* noop */ } };
  }, [active]);
  return <div><h2>فيديوهاتي</h2>
    {(data?.videos || []).map((v: Any) => (
      <div key={v.id} className="card row"><div><strong>{v.title}</strong><div className="muted">تقدم المشاهدة: {v.percent_max}% (مؤشر تفاعل تقريبي)</div></div>
        <button className="btn small primary" onClick={() => setActive(v)}>مشاهدة</button></div>))}
    {active && <div className="card"><h3>{active.title}</h3><div id="yt-player" /></div>}
  </div>;
}

function StudentAttendance() {
  const { data } = useApi(() => api<Any>("GET", "/api/student/attendance"), []);
  return <div><h2>سجل حضوري — النسبة: {data?.attendance_rate ?? "—"}%</h2>
    {(data?.attendance || []).map((a: Any, i: number) => (
      <div key={i} className="card row"><span>{a.date} · {a.group_name}</span><span className={`badge ${attCls(a.status)}`}>{attLabel(a.status)}</span></div>))}
  </div>;
}

/* ============================== PARENT ============================== */
function ParentApp({ lang }: { lang: Lang }) {
  const [tab, setTab] = useState("children");
  const [childId, setChildId] = useState<string | null>(null);
  const nav: [string, string][] = [["children", "children"], ["notifications", "notifications"]];
  return (
    <div className="layout">
      <aside className="sidebar">{nav.map(([k, key]) => <button key={k} className={tab === k ? "nav active" : "nav"} onClick={() => { setTab(k); setChildId(null); }}>{t(lang, key)}</button>)}</aside>
      <main className="main">
        {tab === "notifications" ? <Notifications /> : childId ? <ChildDetail childId={childId} back={() => setChildId(null)} /> : <ChildrenList open={setChildId} />}
      </main>
    </div>
  );
}

function ChildrenList({ open }: Any) {
  const { data, reload } = useApi(() => api<Any>("GET", "/api/parent/children"), []);
  const [f, setF] = useState<Any>({ student_username: "", link_code: "" }); const [msg, setMsg] = useState("");
  return <div><h2>أبنائي</h2><Err msg={msg} />
    {(data?.children || []).map((c: Any) => (
      <div key={c.student_user_id} className="card row" onClick={() => open(c.student_user_id)} role="button">
        <div><strong>{c.student_name}</strong><div className="muted">@{c.student_username}</div></div><span className="badge info">متابعة</span></div>))}
    <div className="card"><h3>ربط ابن جديد</h3>
      <p className="muted">اسم مستخدم الطالب + كود الربط (يظهر عند المدرس في صفحة الطالب).</p>
      <div className="grid2">
        <input placeholder="اسم مستخدم الطالب" value={f.student_username} onChange={(e) => setF({ ...f, student_username: e.target.value })} />
        <input placeholder="كود الربط" value={f.link_code} onChange={(e) => setF({ ...f, link_code: e.target.value })} />
      </div>
      <Busy onClick={async () => { setMsg(""); try { await api("POST", "/api/parent/link", f); reload(); } catch (e) { setMsg(e instanceof ApiError ? e.message : "خطأ"); } }}>ربط الابن</Busy>
    </div></div>;
}

function ChildDetail({ childId, back }: Any) {
  const { data } = useApi(() => api<Any>("GET", `/api/parent/children/${childId}`), [childId]);
  const [msg2, setMsg2] = useState(""); const [expl, setExpl] = useState(""); const [typ, setTyp] = useState("absence_explanation");
  if (!data) return <p>جارٍ التحميل…</p>;
  const attended = data.attendance.filter((a: Any) => a.status === "present" || a.status === "late").length;
  return <div>
    <button className="link" onClick={back}>→ كل الأبناء</button>
    <h2>{data.child.name}</h2>
    <div className="card"><strong>ملخص أسبوعي:</strong> حضر {attended} من آخر {data.attendance.length} حصة مسجلة · نسبة الحضور الكلية: {data.attendance_rate ?? "—"}%
      <div className="muted">المجموعات: {data.enrollments.map((e: Any) => `${e.group_name} (${e.workspace_name})`).join("، ")}</div></div>
    <h3>الحضور</h3>
    {data.attendance.slice(0, 12).map((a: Any, i: number) => <div key={i} className="card row"><span>{a.date} · {a.group_name}</span><span className={`badge ${attCls(a.status)}`}>{attLabel(a.status)}</span></div>)}
    <h3>النتائج</h3>
    {data.results.map((r: Any, i: number) => <div key={i} className="card row"><span>{r.title}</span><span className={`badge ${r.passed ? "ok" : "bad"}`}>{r.score}/{r.max_score}</span></div>)}
    <h3>الفيديوهات</h3>
    {data.videos.map((v: Any, i: number) => <div key={i} className="card row"><span>{v.title}</span><span className="badge muted">شاهد {v.percent_max}%</span></div>)}
    <h3>حصص قادمة</h3>
    {data.upcoming.map((s: Any, i: number) => <div key={i} className="card row"><span>{s.group_name}</span><span className="muted">{s.date} · {s.start_time}</span></div>)}
    <div className="card"><h3>إرسال توضيح غياب / طلب مراجعة حضور للمدرس</h3>
      {msg2 && <div className="alert info">{msg2}</div>}
      <select value={typ} onChange={(e) => setTyp(e.target.value)}><option value="absence_explanation">توضيح غياب</option><option value="correction_request">طلب مراجعة حضور</option></select>
      <textarea value={expl} onChange={(e) => setExpl(e.target.value)} placeholder="اكتب التوضيح…" rows={3} />
      <Busy onClick={async () => { await api("POST", "/api/parent/requests", { student_user_id: childId, type: typ, message: expl }); setExpl(""); setMsg2("تم إرسال التوضيح للمدرس ✓"); }}>إرسال</Busy>
      <p className="muted">حساب ولي الأمر للاطلاع فقط — لا يمكن تعديل الحضور أو الدرجات من هنا.</p>
    </div>
  </div>;
}

/* ============================== ROOT ============================== */
export default function App() {
  const [me, setMe] = useState<Any>(null);
  const [lang, setLang] = useState<Lang>("ar");
  const [view, setView] = useState<"teacher" | "student" | "parent" | null>(null);
  const hash = location.hash;
  const inviteToken = hash.startsWith("#/invite/") ? hash.slice(9) : undefined;
  const resetToken = hash.startsWith("#/reset/") ? hash.slice(8) : undefined;

  const loadMe = useCallback(() => {
    if (!getToken()) { setMe(null); return; }
    api<Any>("GET", "/api/auth/me").then((r) => {
      setMe(r);
      const roles = r.roles;
      if (roles.memberships.some((m: Any) => m.role === "teacher")) setView("teacher");
      else if (roles.enrollments.length) setView("student");
      else if (roles.children.length) setView("parent");
      else setView("parent");
    }).catch(() => { setToken(null); setMe(null); });
  }, []);
  useEffect(loadMe, [loadMe]);
  // Android shell deep links (DECISIONS #32): tutoring://invite/<token> and
  // https://<domain>/invite/<token> are forwarded to the hash invite route.
  useEffect(() => {
    const m = location.pathname.match(/^\/invite\/(.+)$/);
    if (m) { history.replaceState(null, "", `/#/invite/${m[1]}`); location.reload(); return; }
    void (async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (!Capacitor.isNativePlatform()) return;
        const { App: CapApp } = await import("@capacitor/app");
        await CapApp.addListener("appUrlOpen", (e: { url: string }) => {
          const mm = e.url.match(/invite\/(.+)$/);
          if (mm) { location.hash = `#/invite/${mm[1]}`; location.reload(); }
        });
      } catch { /* web build: no native shell */ }
    })();
  }, []);
  useEffect(() => { if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr"; }, [lang]);

  if (!me) return <AuthScreens onDone={loadMe} inviteToken={inviteToken} resetToken={resetToken} />;
  const teacherWs = me.roles.memberships.find((m: Any) => m.role === "teacher")?.workspace_id;
  return (
    <div>
      <header className="topbar">
        <strong>🎓 منصة الدروس</strong>
        <span className="muted">{me.user.name}</span>
        <span className="spacer" />
        {teacherWs && <button className={view === "teacher" ? "btn small primary" : "btn small"} onClick={() => setView("teacher")}>المدرس</button>}
        {me.roles.enrollments.length > 0 && <button className={view === "student" ? "btn small primary" : "btn small"} onClick={() => setView("student")}>الطالب</button>}
        <button className={view === "parent" ? "btn small primary" : "btn small"} onClick={() => setView("parent")}>ولي الأمر</button>
        <button className="btn small" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{lang === "ar" ? "EN" : "عربي"}</button>
        <button className="btn small" onClick={() => { setToken(null); setMe(null); setView(null); }}>{t(lang, "logout")}</button>
      </header>
      {view === "teacher" && teacherWs ? <TeacherApp wid={teacherWs} lang={lang} />
        : view === "student" ? <StudentApp lang={lang} />
        : <ParentApp lang={lang} />}
    </div>
  );
}
