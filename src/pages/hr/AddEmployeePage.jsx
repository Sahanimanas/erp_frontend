/**
 * AddEmployeePage.jsx — create an employee with full bio + work experience
 * GET /employees/departments, /employees/designations, /employees (reporting-to)
 * POST /employees
 */
import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { usePageTitle } from "../../hooks";
import { PageHeader, Card, Button, Input, Select, Textarea } from "../../components/ui";
import { UserPlus, UserCog, Plus, Trash2, Camera, X, FileDown, Eye, EyeOff } from "lucide-react";
import toast from "react-hot-toast";
import apiClient from "../../services/axios";
import { uploadImageFile } from "../../services/upload";
import { printRecord } from "../../utils/printPdf";
import CameraCapture from "../../components/CameraCapture";

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const GENDERS = [{ value: "", label: "Select..." }, { value: "MALE", label: "Male" }, { value: "FEMALE", label: "Female" }, { value: "OTHER", label: "Other" }];
const GENDER_LABEL = { MALE: "Male", FEMALE: "Female", OTHER: "Other" };

// Format checks for the identity/bank fields. Every one is optional — a blank
// value is always valid; only a filled-in value has to match.
const AADHAAR_RE = /^\d{12}$/;
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const BANK_ACCOUNT_RE = /^\d{9,18}$/;

/** Field-level errors for the optional identity / bank / salary fields. */
function validateOptional(form) {
  const errs = {};
  if (form.aadharNumber && !AADHAAR_RE.test(form.aadharNumber)) errs.aadharNumber = "Aadhaar must be 12 digits";
  if (form.panNumber && !PAN_RE.test(form.panNumber)) errs.panNumber = "PAN must look like ABCDE1234F";
  if (form.bankAccount && !BANK_ACCOUNT_RE.test(form.bankAccount)) errs.bankAccount = "Account number must be 9–18 digits";
  if (form.ifscCode && !IFSC_RE.test(form.ifscCode)) errs.ifscCode = "IFSC must look like SBIN0001234";
  if (form.baseSalary !== "" && !(Number(form.baseSalary) >= 0)) errs.baseSalary = "Enter a valid amount";
  if (form.dateOfBirth && form.dateOfBirth > new Date().toISOString().slice(0, 10)) errs.dateOfBirth = "Date of birth can't be in the future";
  return errs;
}

const ROLES = [
  { value: "TEACHER", label: "Teacher" },
  { value: "ACCOUNTANT", label: "Accountant" },
  { value: "PRINCIPAL", label: "Principal" },
  { value: "SCHOOL_ADMIN", label: "Admin" },
];

const EMPTY_EXPERIENCE = { employer: "", role: "", totalExperience: "" };
const dateOnly = (v) => (v ? String(v).slice(0, 10) : "");

/** GET /employees/:id record → this form's state (edit mode prefill). */
function toFormState(emp) {
  const first = emp.user?.firstName || "";
  const last = emp.user?.lastName || "";
  return {
    // A one-word name is stored with lastName = firstName (see submit), so
    // don't show it back as "Ravi Ravi".
    name: (last && last !== first ? `${first} ${last}` : first).trim(),
    email: emp.user?.email || "", phone: emp.user?.phone || "", password: "",
    role: emp.user?.role || "TEACHER",
    city: emp.city || "", address: emp.address || "", permanentAddress: emp.permanentAddress || "",
    joiningDate: dateOnly(emp.dateOfJoining), employeeCode: emp.employeeCode || "",
    departmentId: emp.departmentId || "", designationId: emp.designationId || "", reportingToId: emp.reportingToId || "",
    fatherName: emp.fatherName || "", husbandName: emp.husbandName || "", bloodGroup: emp.bloodGroup || "",
    rfidNumber: emp.rfidNumber || "", qualification: emp.qualification || "", photo: emp.photo || "",
    gender: emp.gender || "", dateOfBirth: dateOnly(emp.dateOfBirth),
    // Normalised the same way typing is, so older records saved with spaces
    // or lower case still pass validation when the employee is re-saved.
    aadharNumber: (emp.aadharNumber || "").replace(/\D/g, ""),
    panNumber: (emp.panNumber || "").toUpperCase().replace(/[^A-Z0-9]/g, ""),
    bankAccount: (emp.bankAccount || "").replace(/\D/g, ""),
    ifscCode: (emp.ifscCode || "").toUpperCase().replace(/[^A-Z0-9]/g, ""),
    baseSalary: emp.baseSalary != null ? String(emp.baseSalary) : "",
  };
}

/**
 * Add Employee at /employee/add; the same form edits an existing employee at
 * /employee/edit/:id (prefilled, saved with PUT, password left unchanged).
 */
export default function AddEmployeePage() {
  const { id: employeeId } = useParams();
  const isEdit = Boolean(employeeId);
  usePageTitle(isEdit ? "Edit Employee" : "Add Employee");
  const navigate = useNavigate();
  const [loadingRecord, setLoadingRecord] = useState(isEdit);

  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [form, setForm] = useState({
    name: "", email: "", phone: "", password: "", role: "TEACHER",
    city: "", address: "", permanentAddress: "", joiningDate: "", employeeCode: "",
    departmentId: "", designationId: "", reportingToId: "",
    fatherName: "", husbandName: "", bloodGroup: "", rfidNumber: "", qualification: "", photo: "",
    gender: "", dateOfBirth: "",
    aadharNumber: "", panNumber: "", bankAccount: "", ifscCode: "", baseSalary: "",
  });
  const [experiences, setExperiences] = useState([{ ...EMPTY_EXPERIENCE }]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [d, g, e] = await Promise.all([
          apiClient.get("/employees/departments"),
          apiClient.get("/employees/designations"),
          apiClient.get("/employees?limit=500"),
        ]);
        if (d.data.success) setDepartments(d.data.data || []);
        if (g.data.success) setDesignations(g.data.data || []);
        if (e.data.success) setEmployees(e.data.data || []);
      } catch (err) { console.error(err); }
    })();
  }, []);

  // Edit mode: load the employee and prefill every field.
  useEffect(() => {
    if (!isEdit) return;
    let cancelled = false;
    setLoadingRecord(true);
    (async () => {
      try {
        const res = await apiClient.get(`/employees/${employeeId}`);
        if (cancelled) return;
        if (!res.data.success) throw new Error(res.data.error || "Employee not found");
        const emp = res.data.data;
        setForm(toFormState(emp));
        const exps = (emp.experiences || []).map((x) => ({
          employer: x.employer || "", role: x.role || "", totalExperience: x.totalExperience || "",
        }));
        setExperiences(exps.length ? exps : [{ ...EMPTY_EXPERIENCE }]);
      } catch (err) {
        if (cancelled) return;
        const msg = err.response?.data?.error || err.message || "Could not load employee";
        setError(msg);
        toast.error(msg);
      } finally {
        if (!cancelled) setLoadingRecord(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isEdit, employeeId]);

  // `clean` normalises the typed value (digits only, upper-case, …). A field
  // that is showing an error is re-checked on every keystroke so the message
  // disappears as soon as the value becomes valid.
  const set = (k, clean = (v) => v) => (e) => {
    const value = clean(e.target.value);
    setForm((f) => ({ ...f, [k]: value }));
    if (fieldErrors[k]) {
      // Each rule reads only its own field, so the current form is enough.
      const again = validateOptional({ ...form, [k]: value })[k];
      setFieldErrors((errs) => {
        const { [k]: _drop, ...rest } = errs;
        return again ? { ...rest, [k]: again } : rest;
      });
    }
  };
  const digits = (v) => v.replace(/\D/g, "");
  const upperAlnum = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

  // Upload a chosen/captured image File to Cloudinary and store its URL.
  const uploadPhoto = async (file) => {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const url = await uploadImageFile(file, "employees");
      setForm((f) => ({ ...f, photo: url }));
      toast.success("Photo uploaded");
    } catch (err) {
      const msg = err?.response?.data?.error || err.message || "Photo upload failed";
      setError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const onPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    uploadPhoto(file);
  };

  const setExp = (i, k) => (e) => setExperiences((rows) => rows.map((r, idx) => idx === i ? { ...r, [k]: e.target.value } : r));
  const addExp = () => setExperiences((r) => [...r, { ...EMPTY_EXPERIENCE }]);
  const removeExp = (i) => setExperiences((r) => r.filter((_, idx) => idx !== i));

  const submit = async (e) => {
    e.preventDefault();
    setError(""); setSuccess("");
    // Editing never changes the password, so it is only required when adding.
    const required = isEdit ? "Name and Email are required" : "Name, Email and Password are required";
    if (!form.name.trim() || !form.email.trim() || (!isEdit && !form.password)) {
      setError(required);
      toast.error(required);
      return;
    }
    const errs = validateOptional(form);
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      toast.error("Please fix the highlighted fields");
      return;
    }
    const parts = form.name.trim().split(/\s+/);
    const firstName = parts[0];
    const lastName = parts.slice(1).join(" ") || parts[0];

    setSaving(true);
    const savingToast = toast.loading(isEdit ? "Updating employee…" : "Saving employee…");
    try {
      if (isEdit) {
        // PUT semantics (see updateEmployee): a blank string CLEARS a nullable
        // field, so send the form values as they are — no `|| undefined`.
        const payload = {
          firstName, lastName, email: form.email, phone: form.phone, role: form.role,
          city: form.city, address: form.address, permanentAddress: form.permanentAddress,
          dateOfJoining: form.joiningDate, employeeCode: form.employeeCode,
          departmentId: form.departmentId, designationId: form.designationId, reportingToId: form.reportingToId,
          fatherName: form.fatherName, husbandName: form.husbandName, bloodGroup: form.bloodGroup,
          rfidNumber: form.rfidNumber, qualification: form.qualification, photo: form.photo,
          gender: form.gender, dateOfBirth: form.dateOfBirth,
          aadharNumber: form.aadharNumber, panNumber: form.panNumber,
          bankAccount: form.bankAccount, ifscCode: form.ifscCode, baseSalary: form.baseSalary,
          experiences: experiences.filter((x) => x.employer.trim()),
        };
        const res = await apiClient.put(`/employees/${employeeId}`, payload);
        if (!res.data.success) throw new Error(res.data.error || "Failed to update employee");
        toast.success(`Employee "${form.name.trim()}" updated`, { id: savingToast });
        navigate("/employee/list");
        return;
      }

      const payload = {
        firstName, lastName,
        email: form.email, password: form.password, phone: form.phone, role: form.role,
        city: form.city, address: form.address, permanentAddress: form.permanentAddress,
        dateOfJoining: form.joiningDate || undefined, employeeCode: form.employeeCode || undefined,
        departmentId: form.departmentId || undefined, designationId: form.designationId || undefined,
        reportingToId: form.reportingToId || undefined, fatherName: form.fatherName,
        husbandName: form.husbandName, bloodGroup: form.bloodGroup || undefined,
        rfidNumber: form.rfidNumber, qualification: form.qualification,
        photo: form.photo || undefined,
        // Blank → undefined: Aadhaar and PAN are UNIQUE columns, so sending ""
        // would make every second employee without one collide.
        gender: form.gender || undefined,
        dateOfBirth: form.dateOfBirth || undefined,
        aadharNumber: form.aadharNumber || undefined,
        panNumber: form.panNumber || undefined,
        bankAccount: form.bankAccount || undefined,
        ifscCode: form.ifscCode || undefined,
        baseSalary: form.baseSalary !== "" ? Math.trunc(Number(form.baseSalary)) : undefined,
        experiences: experiences.filter((x) => x.employer.trim()),
      };
      const res = await apiClient.post("/employees", payload);
      if (res.data.success) {
        const code = res.data.data.employeeCode;
        setSuccess(`Employee "${firstName} ${lastName}" added (code ${code}).`);
        toast.success(`Employee "${firstName} ${lastName}" added (${code})`, { id: savingToast });
        window.scrollTo({ top: 0, behavior: "smooth" });
        setForm((f) => ({
          ...f, name: "", email: "", phone: "", password: "", employeeCode: "", photo: "",
          // Personal / identity fields belong to one person — never carry them over.
          gender: "", dateOfBirth: "", fatherName: "", husbandName: "", bloodGroup: "", rfidNumber: "",
          aadharNumber: "", panNumber: "", bankAccount: "", ifscCode: "", baseSalary: "",
        }));
        setFieldErrors({});
        setExperiences([{ ...EMPTY_EXPERIENCE }]);
      } else {
        const msg = res.data.error || "Failed to add employee";
        setError(msg);
        toast.error(msg, { id: savingToast });
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.message || (isEdit ? "Failed to update employee" : "Failed to add employee");
      setError(msg);
      toast.error(msg, { id: savingToast });
    } finally { setSaving(false); }
  };

  const deptOptions = [{ value: "", label: "Select..." }, ...departments.map((d) => ({ value: d.id, label: d.name }))];
  const desigOptions = [{ value: "", label: "Select..." }, ...designations.map((d) => ({ value: d.id, label: d.name }))];
  // An employee can't report to themselves.
  const empOptions = [{ value: "", label: "Select..." }, ...employees
    .filter((e) => e.id !== employeeId)
    .map((e) => ({ value: e.id, label: e.user ? `${e.user.firstName} ${e.user.lastName}` : e.employeeCode }))];

  const savePdf = () => {
    const deptName = departments.find((d) => d.id === form.departmentId)?.name || "";
    const desigName = designations.find((d) => d.id === form.designationId)?.name || "";
    printRecord({
      title: "Employee Record",
      subtitle: [form.name, desigName, form.employeeCode && `Code ${form.employeeCode}`].filter(Boolean).join("  ·  "),
      photo: form.photo,
      sections: [
        { heading: "Basic Details", rows: [
          ["Name", form.name], ["Gender", GENDER_LABEL[form.gender] || ""], ["Date of Birth", form.dateOfBirth],
          ["Email", form.email], ["Phone", form.phone], ["City", form.city],
          ["Joining Date", form.joiningDate], ["Employee Code", form.employeeCode], ["Department", deptName], ["Designation", desigName],
          ["Father's Name", form.fatherName], ["Husband Name", form.husbandName], ["Blood Group", form.bloodGroup],
          ["RFID Card", form.rfidNumber], ["Qualification", form.qualification], ["Access Role", form.role],
        ] },
        { heading: "Address", rows: [["Address", form.address], ["Permanent Address", form.permanentAddress]] },
        { heading: "Identity & Bank", rows: [
          ["Aadhaar Number", form.aadharNumber], ["PAN Number", form.panNumber],
          ["Bank Account", form.bankAccount], ["IFSC Code", form.ifscCode], ["Monthly Salary", form.baseSalary],
        ] },
        ...(experiences.some((x) => x.employer?.trim()) ? [{
          heading: "Work Experience",
          rows: experiences.filter((x) => x.employer?.trim()).map((x, i) => [
            `#${i + 1} ${x.employer}`, [x.role, x.totalExperience && `(${x.totalExperience})`].filter(Boolean).join(" "),
          ]),
        }] : []),
      ],
    });
  };

  if (loadingRecord) {
    return (
      <div className="space-y-5">
        <PageHeader title="Edit Employee" subtitle="Loading staff record…" icon={<UserCog size={18} />} />
        <Card><div className="p-10 text-center text-sm text-slate-500" role="status">Loading employee…</div></Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={isEdit ? "Edit Employee" : "Add Employee"}
        subtitle={isEdit ? "Update this staff record" : "Create a staff record"}
        icon={isEdit ? <UserCog size={18} /> : <UserPlus size={18} />}>
        <Button size="sm" variant="outline" icon={<FileDown size={14} />} onClick={savePdf}>Save as PDF</Button>
        <Button size="sm" variant="secondary" onClick={() => navigate("/employee/list")}>Employee List</Button>
      </PageHeader>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-sm">{error}</div>}
      {success && <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 p-3 rounded-lg text-sm">{success}</div>}

      <form onSubmit={submit} className="space-y-5">
        <Card title="Basic Details">
          <div className="p-5">
          <div className="flex flex-col lg:flex-row gap-8">
          {/* Photo uploader */}
          <div className="flex flex-col items-center gap-3 shrink-0">
            <div className="relative bg-white p-4 shadow-[0_2px_8px_rgba(0,0,0,0.18)]" style={{ border: "1px solid var(--erp-border)" }}>
              <div className="relative w-52 h-52 overflow-hidden flex items-center justify-center bg-[#ececec]" style={{ border: "1px solid var(--erp-border)" }}>
                {form.photo ? (
                  <>
                    <img src={form.photo} alt="Employee" className="w-full h-full object-cover" />
                    <button type="button" onClick={() => setForm((f) => ({ ...f, photo: "" }))}
                      className="absolute top-1 right-1 p-1 rounded-full bg-white/90 text-slate-600 shadow hover:bg-white" aria-label="Remove photo">
                      <X size={13} />
                    </button>
                  </>
                ) : (
                  <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
                    <circle cx="50" cy="38" r="20" fill="#a4a6a9" />
                    <path d="M8 100 C 10 72 28 62 50 62 C 72 62 90 72 92 100 Z" fill="#a4a6a9" />
                  </svg>
                )}
                {uploading && <span className="absolute inset-x-0 bottom-0 bg-black/50 text-white text-[11px] text-center py-1">Uploading…</span>}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <label className={`text-[12px] font-medium ${uploading ? "text-slate-400 cursor-wait" : "cursor-pointer"}`} style={uploading ? undefined : { color: "var(--erp-primary)" }}>
                {form.photo ? "Change photo" : "Upload photo"}
                <input type="file" accept="image/*" onChange={onPhoto} disabled={uploading} className="hidden" />
              </label>
              <span className="text-slate-300">·</span>
              <button type="button" onClick={() => setCameraOpen(true)} disabled={uploading}
                className="inline-flex items-center gap-1 text-[12px] font-medium disabled:text-slate-400 disabled:cursor-not-allowed" style={{ color: "var(--erp-primary)" }}>
                <Camera size={13} /> Use camera
              </button>
            </div>
            <span className="text-[10px] text-slate-400">JPG/PNG · max 2MB</span>
          </div>

          <CameraCapture open={cameraOpen} onClose={() => setCameraOpen(false)} onCapture={uploadPhoto} />

          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 content-start">
            <Input label="Name *" value={form.name} onChange={set("name")} />
            <Input label="Phone" type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} />
            <Select label="Gender" value={form.gender} onChange={set("gender")} options={GENDERS} />
            <Input label="Date of Birth" type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")}
              max={new Date().toISOString().slice(0, 10)} error={fieldErrors.dateOfBirth} />
            <Input label="Email *" type="email" value={form.email} onChange={set("email")} />
            <Input label="City" value={form.city} onChange={set("city")} />
            <Textarea label="Address" value={form.address} onChange={set("address")} placeholder="Enter Description" />
            <Textarea label="Permanent Address" value={form.permanentAddress} onChange={set("permanentAddress")} placeholder="Enter Description" />
            <Input label="Joining Date" type="date" value={form.joiningDate} onChange={set("joiningDate")} />
            <Input label="Employee Code" value={form.employeeCode} onChange={set("employeeCode")} placeholder="Enter Employee Code (auto if blank)" />
          </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-4 mt-4">
            <Select label="Select Department" value={form.departmentId} onChange={set("departmentId")} options={deptOptions} />
            <Select label="Select Designation" value={form.designationId} onChange={set("designationId")} options={desigOptions} />
            <Input label="Father's Name" value={form.fatherName} onChange={set("fatherName")} />
            <Input label="Husband Name" value={form.husbandName} onChange={set("husbandName")} />
            <div className="sm:col-span-2"><Select label="Reporting To" value={form.reportingToId} onChange={set("reportingToId")} options={empOptions} /></div>
            <Select label="Blood Group" value={form.bloodGroup} onChange={set("bloodGroup")} options={[{ value: "", label: "Select..." }, ...BLOOD_GROUPS.map((b) => ({ value: b, label: b }))]} />
            <Input label="RFID Card Number" value={form.rfidNumber} onChange={set("rfidNumber")} placeholder="Enter RFID Number" />
            <div className="sm:col-span-2"><Input label="Qualification" value={form.qualification} onChange={set("qualification")} /></div>
            <Select label="Access Role" value={form.role} onChange={set("role")} options={ROLES} />
          </div>
          </div>
        </Card>

        <Card title="Identity & Bank Details">
          <div className="p-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
              <Input label="Aadhaar Number" inputMode="numeric" maxLength={12} placeholder="12-digit Aadhaar"
                value={form.aadharNumber} onChange={set("aadharNumber", digits)} error={fieldErrors.aadharNumber} />
              <Input label="PAN Number" maxLength={10} placeholder="ABCDE1234F" autoCapitalize="characters"
                value={form.panNumber} onChange={set("panNumber", upperAlnum)} error={fieldErrors.panNumber} />
              <Input label="Monthly Salary (₹)" type="number" inputMode="numeric" min={0} step={1}
                placeholder="Blank = department salary"
                value={form.baseSalary} onChange={set("baseSalary")} error={fieldErrors.baseSalary} />
              <Input label="Bank Account Number" inputMode="numeric" maxLength={18} placeholder="Account number"
                value={form.bankAccount} onChange={set("bankAccount", digits)} error={fieldErrors.bankAccount} />
              <Input label="IFSC Code" maxLength={11} placeholder="SBIN0001234" autoCapitalize="characters"
                value={form.ifscCode} onChange={set("ifscCode", upperAlnum)} error={fieldErrors.ifscCode} />
            </div>
            <p className="text-[11px] text-slate-400 mt-3">All optional. Salary is the monthly basic pay; allowances and deductions come from the department's salary setup.</p>
          </div>
        </Card>

        <Card title="Work Experience Information">
          <div className="p-5 space-y-3">
            {experiences.map((row, i) => (
              <div key={i} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-3 items-end">
                <Input label={i === 0 ? "Employer" : ""} value={row.employer} onChange={setExp(i, "employer")} placeholder="Previous Employer Name" />
                <Input label={i === 0 ? "Role" : ""} value={row.role} onChange={setExp(i, "role")} placeholder="Enter Role" />
                <Input label={i === 0 ? "Total Experience" : ""} value={row.totalExperience} onChange={setExp(i, "totalExperience")} placeholder="Enter Total Experience" />
                <div className="flex gap-2">
                  {i === experiences.length - 1 && (
                    <button type="button" onClick={addExp} aria-label="Add another row"
                      className="w-[44px] h-[44px] flex items-center justify-center text-white" style={{ background: "var(--erp-primary)", borderRadius: "var(--erp-radius)" }}>
                      <Plus size={18} strokeWidth={3} />
                    </button>
                  )}
                  {experiences.length > 1 && (
                    <button type="button" onClick={() => removeExp(i)} aria-label="Remove this row"
                      className="w-[44px] h-[44px] flex items-center justify-center text-white" style={{ background: "var(--erp-danger)", borderRadius: "var(--erp-radius)" }}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Login Details">
          <div className="p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Login Email *" type="email" value={form.email} onChange={set("email")} placeholder="Used to sign in" />
            {!isEdit && (
            <div className="space-y-1">
              <label className="block text-[14px] font-bold mb-1.5" style={{ color: "var(--erp-text)" }}>Password*</label>
              <div className="relative">
                <input
                  type={showPwd ? "text" : "password"}
                  value={form.password}
                  onChange={set("password")}
                  placeholder="Set a password"
                  className="w-full px-3 py-2 pr-10 text-sm border border-slate-200 rounded-lg bg-white hover:border-slate-300 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 transition-all placeholder-slate-400 text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                  title={showPwd ? "Hide password" : "Show password"}
                  aria-label={showPwd ? "Hide password" : "Show password"}
                >
                  {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            {isEdit
              ? "The employee signs in with this email. Their password is not changed here."
              : "The employee signs in with this email and password."}
          </p>
          </div>
        </Card>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => navigate("/employee/list")}>Cancel</Button>
          <Button type="button" variant="outline" icon={<FileDown size={14} />} onClick={savePdf}>Save as PDF</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : isEdit ? "Update Employee" : "Save Employee"}</Button>
        </div>
      </form>
    </div>
  );
}
