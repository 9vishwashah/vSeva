import ResetSevakPasswordModal from '../components/ResetSevakPasswordModal';
import React, { useState, useEffect, useMemo } from 'react';
import { BRAND } from '@brand';
import { UserProfile, Organization, ContactNumber, ViharEntry, SevaPreference } from '../types';
import { getMissingProfileFields, getProfileCompletion } from '../services/profileCompletion';
import ViharPreferencesFields, { formatSevaPreferences } from '../components/ViharPreferencesFields';
import BulkSevakImport from '../components/BulkSevakImport';
import BottomSheet from '../components/BottomSheet';
import { deliverPdf, deliverFile } from '../services/pdfDelivery';
import { dataService } from '../services/dataService';
import { searchSevaks } from '../services/sevakSearch';
import { OCCUPATIONS } from '../services/occupations';
import { UserPlus, Loader2, CheckCircle, Users, Copy, Check, Trash2, AlertTriangle, Search, Clock, Edit2, X, Download, Printer, ArrowLeft, Footprints, KeyRound, Upload, FileText, Table, Tag, ArrowUpDown } from 'lucide-react';
import ThemedSelect from '../components/ThemedSelect';
import DateOfBirthField from '../components/DateOfBirthField';
import { ageFromDob, formatDob, isValidDob } from '../services/dateOfBirth';
import IDCardBadge from '../components/IDCardBadge';
import { useToast } from '../context/ToastContext';
import CircularProgressBar from '../components/CircularProgressBar';
import Skeleton from '../components/Skeleton';
import Avatar from '../components/Avatar';
import Modal from '../components/Modal';
import StatusScreen from '../components/StatusScreen';
import { toLocalDateKey } from '../services/dateUtils';
import { isDateInViharYear } from '../services/viharYear';
import { useViharYear } from '../context/ViharYearContext';


// Manage Sevaks → Sort
type SortKey = 'login' | 'noVihar' | 'recentVihar' | 'mostVihars' | 'name' | 'serial';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'login', label: 'Last seen' },
  { key: 'noVihar', label: 'No Vihar' },
  { key: 'recentVihar', label: 'Recent Vihar' },
  { key: 'mostVihars', label: 'Most Vihars' },
  { key: 'name', label: 'Name A–Z' },
  { key: 'serial', label: 'Sr. No.' },
];

interface AddSevakProps {
  currentUser: UserProfile;
}

// Formats a UTC ISO timestamp into a human-readable relative string
const formatLastLogin = (isoString?: string): { label: string; color: string } => {
  if (!isoString) return { label: 'Never', color: 'text-ink-3' };

  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  let label: string;
  if (mins < 1) label = 'Just now';
  else if (mins < 60) label = `${mins}m ago`;
  else if (hours < 24) label = `${hours}h ago`;
  else if (days === 1) label = 'Yesterday';
  else if (days < 7) label = `${days} days ago`;
  else if (days < 30) label = `${Math.floor(days / 7)}w ago`;
  else label = new Date(isoString).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });

  const color = days < 3 ? 'text-ok' : days < 14 ? 'text-amber-500' : days < 30 ? 'text-err' : 'text-ink-3';
  return { label, color };
};

// Same relative-day treatment as formatLastLogin, but for a Vihar date
// (a plain date, not a timestamp) scoped to whichever Vihar Year is selected.
// Unlike last-login, this never fades to gray for old dates — long-inactive
// stays red so it reads as a signal worth acting on, not a stale detail.
const formatLastVihar = (dateStr?: string): { label: string; color: string } => {
  if (!dateStr) return { label: 'No Vihar', color: 'text-ink-3' };

  const days = Math.floor((Date.now() - new Date(`${dateStr}T00:00:00`).getTime()) / 86400000);

  let label: string;
  if (days <= 0) label = 'Today';
  else if (days === 1) label = 'Yesterday';
  else if (days < 7) label = `${days} days ago`;
  else if (days < 30) label = `${Math.floor(days / 7)}w ago`;
  else label = new Date(`${dateStr}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });

  const color = days < 7 ? 'text-ok' : days < 30 ? 'text-amber-500' : 'text-err';
  return { label, color };
};

// One label + value cell of the Sevak Details grid. `wide` spans both columns.
const DetailField: React.FC<{ label: string; wide?: boolean; children: React.ReactNode }> = ({ label, wide, children }) => (
  // long values (address, username, email) wrap inside the pop-up instead of running past its edge
  <div className={(wide ? 'col-span-2 min-w-0' : 'min-w-0') + ' [overflow-wrap:anywhere]'}>
    <p className="mb-0.5 text-[11px] font-bold uppercase tracking-wider text-ink-3">{label}</p>
    {children}
  </div>
);

const AddSevak: React.FC<AddSevakProps> = ({ currentUser }) => {
  const { showToast } = useToast();
  const [formData, setFormData] = useState({
    fullName: '',
    mobile: '',
    gender: 'Male',
    alias: '',
  });

  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<{ username: string, password: string, renamed: boolean } | null>(null);
  // The create-Sevak form lives in a pop-up opened from the Organization Members toolbar
  const [addOpen, setAddOpen] = useState(false);
  const openAdd = () => { setError(null); setSuccess(null); setAddOpen(true); };
  const [error, setError] = useState<string | null>(null);

  // State for the list of existing sevaks
  const [sevaks, setSevaks] = useState<UserProfile[]>([]);
  const [loadingSevaks, setLoadingSevaks] = useState(true);
  const [sevaksLoadError, setSevaksLoadError] = useState<'offline' | 'error' | null>(null);

  // UI State
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [editMobile, setEditMobile] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState<{ id: string, name: string } | null>(null);

  const [selectedSevak, setSelectedSevak] = useState<UserProfile | null>(null);
  const [editForm, setEditForm] = useState<{ mobile: string; dateOfBirth: string; anniversaryDate: string; bloodGroup: string; emergencyNumber: string; emergencyContactName: string; occupation: string; occupationDetails: string; address: string; gender: string; alias: string; viharScope: string; sevaPreferences: SevaPreference[] }>({ mobile: '', dateOfBirth: '', anniversaryDate: '', bloodGroup: '', emergencyNumber: '', emergencyContactName: '', occupation: '', occupationDetails: '', address: '', gender: 'Male', alias: '', viharScope: '', sevaPreferences: [] });
  const [showIdCard, setShowIdCard] = useState(false);

  // Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('login');
  const [showExportChoice, setShowExportChoice] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'excel' | null>(null);
  const [showBulkImport, setShowBulkImport] = useState(false);
  
  // Organization State
  const [orgDetails, setOrgDetails] = useState<any>(null);
  const [orgEntries, setOrgEntries] = useState<ViharEntry[]>([]);
  const { selectedVY } = useViharYear();


  const fetchData = async () => {
    try {
      setLoadingSevaks(true);
      setSevaksLoadError(null);
      const [sevaksData, org, entries] = await Promise.all([
        dataService.getOrgSevaks(currentUser.organization_id),
        dataService.getOrganization(currentUser.organization_id),
        dataService.getEntries(currentUser.organization_id),
      ]);
      setSevaks(sevaksData);
      setOrgEntries(entries);
      if (org) setOrgDetails(org);
    } catch (err) {
      console.error("Failed to load data", err);
      showToast("Could not load organization members", 'error');
      setSevaksLoadError(navigator.onLine ? 'error' : 'offline');
    } finally {
      setLoadingSevaks(false);
    }
  };

  // Fetch on mount
  useEffect(() => {
    fetchData();
  }, [currentUser.organization_id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const creds = await dataService.createSevak(currentUser.organization_id, {
        fullName: formData.fullName,
        mobile: formData.mobile,
        gender: formData.gender,
        bloodGroup: undefined,
        emergencyNumber: '',
        address: '',
        alias: formData.alias,
      });

      // the server adds a number when another Sevak (in any group) already has this name
      const wanted = formData.fullName.toLowerCase().replace(/[^a-z0-9]/g, '');
      setSuccess({ ...creds, renamed: creds.username !== wanted });
      showToast(`Sevak ${formData.fullName} added successfully!`, 'success');
      setFormData({ fullName: '', mobile: '', gender: 'Male', alias: '' });
      // Refresh the list after successful addition
      fetchData();
    } catch (err: any) {
      console.error(err);
      const msg = err.message || "Failed to add sevak. Ensure backend functions are deployed.";
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast("Username copied to clipboard", 'info');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDelete = async (userId: string, userName: string) => {
    setShowDeleteModal({ id: userId, name: userName });
  };

  const confirmDelete = async () => {
    if (!showDeleteModal) return;
    const { id: userId, name: userName } = showDeleteModal;
    
    setDeletingId(userId);
    setShowDeleteModal(null);
    try {
      await dataService.deleteSevak(userId);
      // Remove from local state immediately
      setSevaks(prev => prev.filter(s => s.id !== userId));
      if (selectedSevak?.id === userId) setSelectedSevak(null);
      showToast(`${userName} has been removed.`, 'success');
    } catch (err: any) {
      showToast(`Failed to delete user: ${err.message}`, 'error');
      console.error(err);
    } finally {
      setDeletingId(null);
    }
  };

  // origin: the centre of the avatar that was tapped; the profile pop-up grows out of it (and shrinks back)
  const [profileOrigin, setProfileOrigin] = useState<{ x: number; y: number } | null>(null);
  const openModal = (sevak: UserProfile, from?: HTMLElement) => {
    const r = from?.getBoundingClientRect();
    setProfileOrigin(r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
    setSelectedSevak(sevak);
    setEditingId(null);
  };

  const startEdit = (sevak: UserProfile) => {
    setEditingId(sevak.id);
    setEditForm({
      mobile: sevak.mobile || '',
      dateOfBirth: sevak.date_of_birth || '',
      anniversaryDate: sevak.anniversary_date || '',
      bloodGroup: sevak.blood_group || 'O+',
      emergencyNumber: sevak.emergency_number || '',
      emergencyContactName: sevak.emergency_contact_name || '',
      occupation: sevak.occupation || '',
      occupationDetails: sevak.occupation_details || '',
      address: sevak.address || '',
      gender: sevak.gender || 'Male',
      alias: sevak.alias || '',
      viharScope: sevak.vihar_scope || '',
      sevaPreferences: (sevak.seva_preferences || []) as SevaPreference[],
    });
  };

  const handleSaveProfile = async () => {
    if (!selectedSevak) return;
    if (editForm.occupation === 'Other' && !editForm.occupationDetails.trim()) {
      showToast('Please specify the occupation', 'error');
      return;
    }
    if (editForm.dateOfBirth && !isValidDob(editForm.dateOfBirth)) {
      showToast('Please pick a valid date of birth', 'error');
      return;
    }
    if (editForm.anniversaryDate && !isValidDob(editForm.anniversaryDate)) {
      showToast('Please pick a valid anniversary date', 'error');
      return;
    }
    setSavingId(selectedSevak.id);

    try {
      await dataService.updateSevakDetails(selectedSevak.id, {
        dateOfBirth: editForm.dateOfBirth || undefined,
        ...(editForm.anniversaryDate !== (selectedSevak.anniversary_date || '') ? { anniversaryDate: editForm.anniversaryDate || null } : {}),
        bloodGroup: editForm.bloodGroup,
        emergencyNumber: editForm.emergencyNumber,
        emergencyContactName: editForm.emergencyNumber ? editForm.emergencyContactName : '',
        occupation: editForm.occupation,
        occupationDetails: editForm.occupation ? editForm.occupationDetails : '',
        address: editForm.address,
        gender: editForm.gender,
        alias: editForm.alias,
        ...(BRAND.sevakViharPreferences ? { viharScope: editForm.viharScope, sevaPreferences: editForm.sevaPreferences } : {}),
      });
      // update local
      const updated = { ...selectedSevak, date_of_birth: editForm.dateOfBirth || selectedSevak.date_of_birth || null, anniversary_date: editForm.anniversaryDate || null, blood_group: editForm.bloodGroup, emergency_number: editForm.emergencyNumber, emergency_contact_name: editForm.emergencyNumber ? editForm.emergencyContactName.trim() || null : null, occupation: editForm.occupation || null, occupation_details: editForm.occupation ? editForm.occupationDetails.trim() || null : null, address: editForm.address, gender: editForm.gender, alias: editForm.alias.trim() || null,
        ...(BRAND.sevakViharPreferences ? { vihar_scope: (editForm.viharScope || null) as UserProfile['vihar_scope'], seva_preferences: editForm.sevaPreferences.length ? editForm.sevaPreferences : null } : {}) };
      setSevaks(prev => prev.map(s => s.id === selectedSevak.id ? updated : s));
      setSelectedSevak(updated);
      showToast(`Profile updated successfully!`, 'success');
      setEditingId(null);
    } catch (err: any) {
      showToast(err.message || 'Failed to update profile', 'error');
      console.error(err);
    } finally {
      setSavingId(null);
    }
  };

  // Most recent Vihar date per sevak within the selected Vihar Year — same
  // relative-time treatment as last login, but scoped to selectedVY.
  // Also how many Vihars each Sevak did in that year (for the Sort tab). Car Seva counts: it is part of the Vihar.
  const { lastViharMap, viharCountMap } = useMemo(() => {
    const map: Record<string, string> = {};
    const count: Record<string, number> = {};
    orgEntries.forEach(entry => {
      if (!isDateInViharYear(entry.vihar_date, selectedVY)) return;
      new Set([...(entry.sevaks || []), ...(entry.car_seva_sevaks || [])]).forEach(username => {
        count[username] = (count[username] || 0) + 1;
        if (!map[username] || entry.vihar_date > map[username]) {
          map[username] = entry.vihar_date;
        }
      });
    });
    return { lastViharMap: map, viharCountMap: count };
  }, [orgEntries, selectedVY.start.getTime(), selectedVY.end.getTime()]);

  // Profile completion (getMissingProfileFields / getProfileCompletion) comes from services/profileCompletion.




  // Sr. No. follows the order Sevaks were added (#1 = the first one ever added) and stays with the card,
  // whatever order the cards are shown in.
  const serialById = useMemo(() => {
    const ordered = [...sevaks].sort((a, b) =>
      (a.created_at || '').localeCompare(b.created_at || '') || a.id.localeCompare(b.id));
    return Object.fromEntries(ordered.map((s, i) => [s.id, i + 1])) as Record<string, number>;
  }, [sevaks]);

  const noViharCount = sevaks.filter(s => !viharCountMap[s.username]).length;
  const byName = (a: UserProfile, b: UserProfile) => (a.full_name || '').localeCompare(b.full_name || '');
  const loginTime = (s: UserProfile) => (s.last_login_at ? new Date(s.last_login_at).getTime() : 0);
  // The Sort tab: "No Vihar" also narrows the list to the Sevaks without a Vihar this Vihar Year
  const sortedSevaks = (sortKey === 'noVihar' ? sevaks.filter(s => !viharCountMap[s.username]) : [...sevaks]).sort((a, b) => {
    switch (sortKey) {
      case 'noVihar': return byName(a, b);
      case 'recentVihar': return (lastViharMap[b.username] || '').localeCompare(lastViharMap[a.username] || '') || byName(a, b);
      case 'mostVihars': return (viharCountMap[b.username] || 0) - (viharCountMap[a.username] || 0) || byName(a, b);
      case 'name': return byName(a, b);
      case 'serial': return (serialById[a.id] || 0) - (serialById[b.id] || 0);
      default: return loginTime(b) - loginTime(a);
    }
  });

  // name, username, alias ("vp47" = "VP 47") or mobile; an exact alias match first (services/sevakSearch.ts)
  const filteredSevaks = searchSevaks<UserProfile>(sortedSevaks, searchQuery);

  const exportRows = () => [...sevaks]
    .sort((a, b) => (serialById[a.id] || 0) - (serialById[b.id] || 0))
    .map(s => ({
      'Sr. No': serialById[s.id],
      Name: s.full_name,
      Alias: s.alias || '',
      Username: s.username,
      Mobile: s.mobile,
      Gender: s.gender || '',
      'Date of Birth': formatDob(s.date_of_birth),
      Age: ageFromDob(s.date_of_birth)?.toString() ?? '',
      Anniversary: formatDob(s.anniversary_date),
      ...(BRAND.sevakViharPreferences ? { 'Vihar Type': s.vihar_scope || '', 'Seva Preference': formatSevaPreferences(s.seva_preferences) } : {}),
    }));

  const exportMembers = async (kind: 'pdf' | 'excel') => {
    if (sevaks.length === 0) {
      showToast("No members to download", 'error');
      return;
    }
    setExporting(kind);
    const rows = exportRows();
    const base = `${BRAND.shortName}_Sevaks_${toLocalDateKey(new Date())}`.replace(/\s+/g, '_');
    try {
      if (kind === 'excel') {
        const XLSX = await import('xlsx');
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Sevaks');
        const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        await deliverFile(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${base}.xlsx`);
      } else {
        const needsIndic = rows.some(r => Object.values(r).some(v => /[\u0900-\u097F\u0A80-\u0AFF]/.test(String(v))));
        const [{ default: jsPDF }, { default: autoTable }, fonts] = await Promise.all([
          import('jspdf'),
          import('jspdf-autotable'),
          needsIndic
            ? Promise.all([import('../assets/NotoSansDevanagari-Regular'), import('../assets/NotoSansGujarati-Regular')])
            : Promise.resolve(null),
        ]);
        const doc = new jsPDF({ orientation: BRAND.sevakViharPreferences ? 'landscape' : 'portrait' });
        if (fonts) {
          doc.addFileToVFS('NotoSansDevanagari-Regular.ttf', fonts[0].NotoSansDevanagariBase64);
          doc.addFont('NotoSansDevanagari-Regular.ttf', 'NotoSansDevanagari', 'normal');
          doc.addFileToVFS('NotoSansGujarati-Regular.ttf', fonts[1].NotoSansGujaratiBase64);
          doc.addFont('NotoSansGujarati-Regular.ttf', 'NotoSansGujarati', 'normal');
        }
        const title = orgDetails?.name ? `${orgDetails.name}${orgDetails.city ? `, ${orgDetails.city}` : ''}` : BRAND.name;
        doc.setFontSize(14);
        doc.text(title, 14, 16);
        doc.setFontSize(9);
        doc.setTextColor(120);
        doc.text(`Sevaks: ${rows.length}   ·   ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`, 14, 22);
        const head = Object.keys(rows[0]);
        autoTable(doc, {
          startY: 27,
          head: [head],
          body: rows.map(r => head.map(h => String((r as Record<string, unknown>)[h] ?? ''))),
          styles: { fontSize: 8, lineColor: [220, 220, 220], lineWidth: 0.2, textColor: [30, 30, 30] },
          headStyles: { fillColor: [222, 107, 56], textColor: 255 },
          alternateRowStyles: { fillColor: [255, 250, 245] },
          didParseCell: (hook) => {
            const text = hook.cell.raw != null ? String(hook.cell.raw) : '';
            if (/[\u0A80-\u0AFF]/.test(text)) hook.cell.styles.font = 'NotoSansGujarati';
            else if (/[\u0900-\u097F]/.test(text)) hook.cell.styles.font = 'NotoSansDevanagari';
          },
        });
        await deliverPdf(doc, `${base}.pdf`);
      }
      setShowExportChoice(false);
    } catch (err) {
      console.error('Export failed', err);
      showToast('Could not create the file', 'error');
    } finally {
      setExporting(null);
    }
  };


  // Welcome message sent from the green WhatsApp button on a Sevak's card. *text* is bold in WhatsApp.
  // The install link is the site's /install page (dist/install.html): WhatsApp shows the app's logo and name
  // for it, then it opens the Play Store. A direct Play Store link often shows no preview at all.
  const generateWhatsAppMessage = (sevak: UserProfile) => {
    const groupName = orgDetails?.name || 'your Vihar Seva group';
    const username = String(sevak.username || '').replace(/@vsevak(\.in)?$/i, '');
    const site = BRAND.siteUrl || window.location.origin;
    const installUrl = BRAND.playStoreUrl ? `${site}/install` : site;
    const viceName = orgDetails?.vice_captain_name?.trim();
    // Hinglish, signed off by the Captain and Vice Captain (owner's wording, 27 Nov 2026)
    const lines = [
      `Pranam *${sevak.full_name}*`,
      '',
      `Aapko *${groupName}* ne ${BRAND.name} App me successfully add kar diya hai.`,
      '',
      'Login Details:',
      `Username: ${username}`,
      `Password: ${sevak.mobile}`,
      '',
      ...(BRAND.playStoreUrl
        ? [`Android ke liye ${BRAND.name} App install karein:`, installUrl]
        : [`${BRAND.name} App install karein:`, `${site}/`]),
      ...(BRAND.instagram ? ['', 'Instagram pe follow karein:', BRAND.instagram.url] : []),
      '',
      'For More Detail Contact,',
      `*${currentUser.full_name}*`,
      ...(viceName ? [`*${viceName}*`] : []),
    ];
    const message = lines.join('\n');

    return encodeURIComponent(message);
  };

  // A gentle Vihar reminder, prefilled with the sevak's own last-recorded
  // Vihar date (within the selected Vihar Year) so it reads as personal.
  const generateViharReminderMessage = (sevak: UserProfile) => {
    const lastDate = lastViharMap[sevak.username];
    const site = BRAND.siteUrl || window.location.origin;
    const viceName = orgDetails?.vice_captain_name?.trim();
    // Hinglish (owner's wording, 27 Nov 2026). No Vihar yet this Vihar Year: say so instead of a date.
    const lastLine = lastDate
      ? `Aapka pichhla Vihar *${new Date(`${lastDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}* ko hua tha.`
      : 'Is Vihar Year me aapka koi Vihar abhi tak record nahi hua hai.';
    const groupName = orgDetails?.name || 'aapke Vihar Seva group';
    const message = [
      `Pranam ${sevak.full_name}`,
      '',
      `Aapko ${groupName} ke sambandh mein ek vinamra yaad dilayi ja rahi hai.`,
      '',
      lastLine,
      '',
      '*Aapse nivedan hai ki kripya Vihar karein aur apni Seva ko nirantar jaari rakhein.*',
      '',
      ...(BRAND.playStoreUrl
        ? [`${BRAND.name} App Android par install karein:`, `${site}/install`]
        : [`${BRAND.name} App install karein:`, `${site}/`]),
      '',
      '*Adhik jaankari ke liye sampark karein:*',
      currentUser.full_name,
      ...(viceName ? [viceName] : []),
    ].join('\n');
    return encodeURIComponent(message);
  };

  // Border/background/text triplet per last-Vihar recency, matching the
  // color scale formatLastVihar already computes.
  const viharButtonClasses = (color: string) => {
    if (color === 'text-ok') return 'bg-ok-soft text-ok';
    if (color === 'text-amber-500') return 'bg-warn-soft text-warn';
    if (color === 'text-err') return 'bg-err-soft text-err';
    return 'bg-sunken text-ink-2';
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 md:space-y-4">

      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display text-[1.7rem] sm:text-[2.3rem] font-extrabold text-ink flex items-center gap-2">
            <UserPlus size={20} className="text-brand-700 shrink-0" />
            Manage Sevaks
          </h1>
          <p className="text-xs text-ink-2">Add Sevaks, share their login, open a profile or send a Vihar reminder</p>
        </div>
        {!loadingSevaks && (
          <span className="mb-0.5 shrink-0 text-xs font-bold text-brand-700 bg-brand-100 px-2.5 py-1 rounded-full whitespace-nowrap">
            {sevaks.length} {sevaks.length === 1 ? 'Member' : 'Members'}
          </span>
        )}
      </div>

      {/* Toolbar: search, then Add / Bulk upload / Export in one row (no card around it, so the list starts higher) */}
      <div className="space-y-2.5 sm:flex sm:items-center sm:gap-3 sm:space-y-0">
        <div className="relative w-full sm:flex-1">
          <input
            type="text"
            placeholder="Search name, alias or mobile..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-11 pl-10 pr-4 bg-white ring-1 ring-inset ring-line rounded-full focus:ring-2 focus:ring-brand outline-none text-sm"
          />
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" size={18} />
        </div>
        <div className="grid grid-cols-[1.25fr_1fr_1fr] gap-2 sm:flex">
          <button
            type="button"
            onClick={openAdd}
            className="flex min-w-0 items-center justify-center gap-1.5 h-11 px-3 bg-brand hover:bg-brand-600 text-ink rounded-full transition active:translate-y-px text-sm font-semibold whitespace-nowrap"
          >
            <UserPlus size={16} className="shrink-0" />
            Add Sevak
          </button>
          <button
            onClick={() => setShowBulkImport(true)}
            className="flex min-w-0 items-center justify-center gap-1.5 h-11 px-3 bg-surface ring-1 ring-inset ring-line text-ink rounded-full hover:bg-sunken/60 transition-colors text-sm font-semibold whitespace-nowrap"
            title="Add many Sevaks from a CSV or Excel file"
          >
            <Upload size={15} className="shrink-0 text-ink-2" />
            <span className="truncate min-[400px]:hidden">Upload</span>
            <span className="hidden truncate min-[400px]:inline">Bulk upload</span>
          </button>
          <button
            onClick={() => setShowExportChoice(true)}
            className="flex min-w-0 items-center justify-center gap-1.5 h-11 px-3 bg-surface ring-1 ring-inset ring-line text-ink rounded-full hover:bg-sunken/60 transition-colors text-sm font-semibold whitespace-nowrap"
            title="Download the member list"
          >
            <Download size={15} className="shrink-0 text-ink-2" />
            <span className="truncate">Export</span>
          </button>
        </div>
      </div>

      {/* Sort tab: change the order of the cards; "No Vihar" shows only those without a Vihar this Vihar Year */}
      {!loadingSevaks && sevaks.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-ink-2">
            <ArrowUpDown size={13} aria-hidden="true" /> Sort
          </span>
          <div className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Sort Sevaks">
            {SORTS.map(o => {
              const on = sortKey === o.key;
              return (
                <button
                  key={o.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setSortKey(o.key)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold whitespace-nowrap transition-colors ${on ? 'bg-ink text-surface' : 'bg-surface text-ink-2 ring-1 ring-inset ring-line hover:bg-sunken/60'}`}
                >
                  {o.label}
                  {o.key === 'noVihar' && (
                    <span className={`num inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${on ? 'bg-surface/20 text-surface' : 'bg-err-soft text-err'}`}>{noViharCount}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Members: one card each, straight on the page */}
      <div>
          {loadingSevaks ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[...Array(4)].map((_, i) => (
                <Skeleton key={i} className="h-[110px] w-full rounded-[20px]" />
              ))}
            </div>
          ) : sevaksLoadError ? (
            <StatusScreen variant={sevaksLoadError} onRetry={fetchData} compact />
          ) : sevaks.length === 0 ? (
            <div className="p-8 text-center text-ink-2">No members found. Add your first member above.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredSevaks.length === 0 ? (
                <div className="col-span-full p-12 text-center text-ink-3 font-medium">
                  {searchQuery ? `No members found matching "${searchQuery}"` : sortKey === 'noVihar' ? 'Every Sevak has done a Vihar this Vihar Year.' : 'No members found'}
                </div>
              ) : (
                filteredSevaks.map((sevak, index) => {
                  const { label, color } = formatLastLogin(sevak.last_login_at);
                  const { label: viharLabel, color: viharColor } = formatLastVihar(lastViharMap[sevak.username]);
                  const pct = getProfileCompletion(sevak);

                   return (
                    <div key={sevak.id} className="bg-surface rounded-card p-4 ring-1 ring-inset ring-line flex flex-col group overflow-hidden relative">

                      {/* Top Line: Sr No + Name + Last Seen */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="num text-[12px] font-semibold text-ink-2 bg-sunken h-6 px-2 inline-flex items-center rounded-full whitespace-nowrap flex-shrink-0">
                            #{serialById[sevak.id] ?? index + 1}
                          </span>
                          <h3 className="text-[16px] font-semibold text-ink truncate group-hover:text-brand-700 transition-colors">
                            {sevak.full_name}
                          </h3>
                        </div>
                        {/* Last seen + send login: "Never" = not signed in yet, so the login message is one tap away.
                            The label keeps showing when they last opened the app; the tap always sends the login. */}
                        <a
                          href={`https://wa.me/91${sevak.mobile}?text=${generateWhatsAppMessage(sevak)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Send login details to ${sevak.full_name} on WhatsApp`}
                          aria-label={`Last seen ${label}. Send login details to ${sevak.full_name} on WhatsApp`}
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-1.5 whitespace-nowrap h-8 pl-2 pr-3 rounded-full flex-shrink-0 bg-[#25D366]/10 ring-1 ring-inset ring-[#25D366]/30 hover:bg-[#25D366]/20 active:scale-[0.97] transition"
                        >
                          <svg viewBox="0 0 24 24" fill="currentColor" className="w-[15px] h-[15px] shrink-0 text-[#128C4B]" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                          <span className={`text-[12px] font-semibold ${color}`}>{label}</span>
                        </a>
                      </div>

                      {/* Bottom Row: avatar (opens the profile) + alias + Last Vihar reminder */}
                      <div className="mt-3 flex min-w-0 gap-2 items-center">
                        <button
                          type="button"
                          onClick={(e) => openModal(sevak, e.currentTarget)}
                          className="w-12 h-12 flex-shrink-0 rounded-full transition-transform hover:scale-[1.06] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                          title={`Open ${sevak.full_name}'s profile (${pct}% complete)`}
                          aria-label={`Open ${sevak.full_name}'s profile, ${pct}% complete`}
                        >
                          <CircularProgressBar
                            percent={pct}
                            animate={false}
                            strokeWidth={8}
                            barColor={pct === 100 ? '#16a34a' : pct >= 50 ? '#d97706' : '#dc2626'}
                            trackColor="#e5e7eb"
                            centerContent={<Avatar name={sevak.full_name} url={sevak.avatar_url} size={34} className="text-[11px]" />}
                          />
                        </button>
                        {/* Alias: many groups know Sevaks by it (e.g. a register number "VP 47"), so it gets its own
                            badge that never gets cut off by a long name */}
                        {sevak.alias && (
                          <span
                            className="shrink-0 max-w-[45%] h-9 px-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100"
                            title={`Alias: ${sevak.alias}`}
                          >
                            <Tag size={13} className="shrink-0" aria-hidden="true" />
                            <span className="num truncate text-[13px] font-bold">{sevak.alias}</span>
                          </span>
                        )}
                        <a
                          href={`https://wa.me/91${sevak.mobile}?text=${generateViharReminderMessage(sevak)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 h-9 px-3 rounded-full transition-colors hover:brightness-95 ${viharButtonClasses(viharColor)}`}
                          title="Send Vihar reminder via WhatsApp"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Footprints size={14} className="shrink-0" />
                          <span className="truncate text-[13px] font-semibold">
                            {viharLabel}
                            {viharCountMap[sevak.username] > 0 && <span className="opacity-70"> · {viharCountMap[sevak.username]} {viharCountMap[sevak.username] === 1 ? 'Vihar' : 'Vihars'}</span>}
                          </span>
                        </a>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
      </div>


      {/* Add Sevak pop-up */}
      <Modal open={addOpen} onClose={() => !loading && setAddOpen(false)} maxWidth="max-w-md" closeOnBackdrop={!loading}>
        <div className="p-5 flex justify-between items-start gap-3 shrink-0 border-b border-line">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-2xl bg-brand text-ink flex items-center justify-center shrink-0"><UserPlus size={20} /></span>
            <div className="min-w-0">
              <h3 className="display text-[1.4rem] font-bold text-ink">Add New Sevak</h3>
              <p className="text-[13px] text-ink-2 mt-0.5">Creates their profile and login</p>
            </div>
          </div>
          <button type="button" onClick={() => setAddOpen(false)} disabled={loading} aria-label="Close" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-sunken text-ink hover:bg-line transition-colors shrink-0 disabled:opacity-50">
            <X size={18} />
          </button>
        </div>

        {success ? (
          <div className="p-5 overflow-y-auto text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-ok-soft text-ok">
              <CheckCircle size={28} />
            </div>
            <h4 className="display text-[1.4rem] font-bold text-ink">Sevak added</h4>
            <p className="text-sm text-ink-2 mt-1">Share these sign-in details with the Sevak:</p>
            <div className="mt-4 rounded-2xl bg-sunken/60 ring-1 ring-inset ring-line p-4 text-left space-y-1.5 [overflow-wrap:anywhere]">
              <p className="text-sm text-ink-2">Username: <span className="font-semibold text-ink">{success.username}</span></p>
              <p className="text-sm text-ink-2">Password: <span className="num font-semibold text-ink">{success.password}</span></p>
            </div>
            {success.renamed && (
              <p className="mt-3 text-xs text-ink-2">Another Sevak already uses this name, so a number was added to the username. The Sevak can still sign in with their name and mobile number.</p>
            )}
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => setSuccess(null)} className="flex-1 h-12 rounded-full text-[15px] font-semibold bg-surface ring-1 ring-inset ring-line text-ink">
                Add another
              </button>
              <button type="button" onClick={() => setAddOpen(false)} className="flex-1 h-12 rounded-full text-[15px] font-semibold bg-brand text-ink hover:bg-brand-600">
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
            <div className="p-5 space-y-4 overflow-y-auto min-h-0">
            {error && (
              <div role="alert" className="bg-err-soft text-err px-4 py-3 rounded-2xl text-sm font-medium flex items-start gap-2">
                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                <span className="[overflow-wrap:anywhere]">{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="sevak-name" className="block text-sm font-medium text-ink-2 mb-1.5">Full Name</label>
              <input
                id="sevak-name"
                type="text"
                required
                autoFocus
                className="w-full h-12 rounded-field bg-white ring-1 ring-inset ring-line px-4 text-[16px] font-medium text-ink outline-none transition focus:ring-2 focus:ring-brand"
                placeholder="e.g. Rahul Jain"
                value={formData.fullName}
                onChange={e => setFormData({ ...formData, fullName: e.target.value })}
              />
            </div>

            <div>
              <label htmlFor="sevak-mobile" className="block text-sm font-medium text-ink-2 mb-1.5">Mobile Number</label>
              <input
                id="sevak-mobile"
                type="tel"
                inputMode="numeric"
                required
                maxLength={10}
                className="num w-full h-12 rounded-field bg-white ring-1 ring-inset ring-line px-4 text-[16px] font-medium text-ink outline-none transition focus:ring-2 focus:ring-brand tracking-wide"
                placeholder="10-digit number"
                value={formData.mobile}
                onChange={e => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setFormData({ ...formData, mobile: val });
                }}
              />
              <p className="text-xs text-ink-3 mt-1.5">Also used as their password. The Sevak fills in the rest on their profile.</p>
            </div>

            <div>
              <label htmlFor="sevak-alias" className="block text-sm font-medium text-ink-2 mb-1.5">Alias <span className="font-normal text-ink-3">(optional)</span></label>
              <input
                id="sevak-alias"
                type="text"
                maxLength={60}
                className="w-full h-12 rounded-field bg-white ring-1 ring-inset ring-line px-4 text-[16px] font-medium text-ink outline-none transition focus:ring-2 focus:ring-brand"
                placeholder="e.g. Rahul Paldi, Bhai"
                value={formData.alias}
                onChange={e => setFormData({ ...formData, alias: e.target.value })}
              />
            </div>

            <div>
              <span className="block text-sm font-medium text-ink-2 mb-1.5">Gender</span>
              <div role="radiogroup" aria-label="Gender" className="flex gap-1 bg-sunken p-1 rounded-full">
                {(['Male', 'Female'] as const).map(g => (
                  <button
                    key={g}
                    type="button"
                    role="radio"
                    aria-checked={formData.gender === g}
                    onClick={() => setFormData({ ...formData, gender: g })}
                    className={`flex-1 h-10 rounded-full text-[15px] font-semibold transition-colors ${formData.gender === g ? 'bg-brand text-ink' : 'text-ink-2 hover:text-ink'}`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            </div>
            <div className="flex gap-3 p-4 border-t border-line shrink-0">
              <button type="button" onClick={() => setAddOpen(false)} disabled={loading} className="flex-1 h-12 rounded-full text-[15px] font-semibold bg-surface ring-1 ring-inset ring-line text-ink disabled:opacity-50">
                Cancel
              </button>
              <button type="submit" disabled={loading} className="flex flex-[1.6] items-center justify-center gap-2 h-12 rounded-full text-[15px] font-semibold bg-brand text-ink hover:bg-brand-600 disabled:opacity-60 active:translate-y-px whitespace-nowrap">
                {loading ? <Loader2 className="animate-spin" size={18} /> : <UserPlus size={18} />}
                {loading ? 'Creating...' : 'Create Sevak Account'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <BulkSevakImport open={showBulkImport} onClose={() => setShowBulkImport(false)} orgId={currentUser.organization_id} onCreated={fetchData} />

      <BottomSheet open={showExportChoice} onClose={() => { if (!exporting) setShowExportChoice(false); }} maxWidth="max-w-sm">
        <div className="px-5 pt-3 pb-5 md:pt-5">
          <p className="m-0 text-base font-extrabold text-ink">Export member list</p>
          <p className="m-0 mt-0.5 text-xs text-ink-2">{sevaks.length} members, numbered in the order they were added</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {([['pdf', 'PDF', FileText, 'text-err bg-err-soft'], ['excel', 'Excel', Table, 'text-ok bg-ok-soft']] as const).map(([kind, label, Icon, tone]) => (
              <button
                key={kind}
                type="button"
                disabled={!!exporting}
                onClick={() => exportMembers(kind)}
                className={`flex flex-col items-center justify-center gap-1.5 py-5 rounded-2xl font-extrabold text-sm active:scale-[0.98] transition disabled:opacity-60 ${tone}`}
              >
                {exporting === kind ? <Loader2 size={24} className="animate-spin" /> : <Icon size={24} />}
                {label}
              </button>
            ))}
          </div>
        </div>
      </BottomSheet>

      {/* View More Details Modal */}
      <Modal open={!!selectedSevak} onClose={() => { setSelectedSevak(null); setEditingId(null); setShowIdCard(false); }} maxWidth="max-w-md" origin={profileOrigin}>
        {selectedSevak && (() => {
          const editing = editingId === selectedSevak.id;
          const missing = getMissingProfileFields(selectedSevak);
          const modalPct = getProfileCompletion(selectedSevak);
          const pctColor = modalPct === 100 ? { bg: '#dcfce7', text: '#16a34a' } : modalPct >= 50 ? { bg: '#fef3c7', text: '#d97706' } : { bg: '#fee2e2', text: '#dc2626' };
          const joined = selectedSevak.created_at && !isNaN(new Date(selectedSevak.created_at).getTime())
            ? new Date(selectedSevak.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
            : null;
          const inp = 'w-full h-11 px-3.5 rounded-xl ring-1 ring-inset ring-line text-[15px] text-ink bg-white focus:ring-2 focus:ring-ink outline-none';
          const close = () => { setSelectedSevak(null); setEditingId(null); setShowIdCard(false); };
          return (
          <>
            <div className="px-5 py-4 border-b border-line flex justify-between items-center gap-3 bg-surface shrink-0">
              <h3 className="display text-[1.4rem] font-bold text-ink flex items-center gap-2.5">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 shrink-0"><Users size={18} /></span>
                Sevak Details
              </h3>
              <button onClick={close} aria-label="Close" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-sunken text-ink hover:bg-line transition-colors shrink-0 disabled:opacity-40">
                <X size={18} />
              </button>
            </div>

            <div className="px-5 py-4 overflow-y-auto flex-1">
              {showIdCard ? (
                 <div className="flex flex-col items-center justify-center py-3 min-h-[40vh]">
                    <IDCardBadge user={selectedSevak} orgName={orgDetails?.name || ''} orgCity={orgDetails?.city || orgDetails?.town || null} />
                    <p className="text-xs text-ink-2 mt-4 text-center max-w-xs print:hidden">
                        Print this badge. Scanning the QR code will verify the identity.
                    </p>
                 </div>
              ) : (
                <>
                  {/* Identity */}
                  <div className="flex items-center gap-3">
                    <div className="w-14 h-14 shrink-0">
                      <Avatar name={selectedSevak.full_name} url={selectedSevak.avatar_url} size={56} variant="gradient" className="text-xl" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-base font-bold leading-snug text-ink break-words">{selectedSevak.full_name}{selectedSevak.alias && <span className="font-semibold text-ink-2"> ({selectedSevak.alias})</span>}</h4>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        {editing ? (
                          <div className="flex bg-sunken p-0.5 rounded-full">
                            {['Male', 'Female'].map(g => (
                              <button key={g} type="button" onClick={() => setEditForm({ ...editForm, gender: g })}
                                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all ${editForm.gender === g ? 'bg-brand text-ink' : 'text-ink-2 hover:text-ink'}`}>{g}</button>
                            ))}
                          </div>
                        ) : (
                          <span className={`font-bold ${selectedSevak.gender === 'Female' ? 'text-pink-600' : 'text-info'}`}>{selectedSevak.gender || 'Unknown'}</span>
                        )}
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: pctColor.bg, color: pctColor.text }}>Profile {modalPct}%</span>
                      </div>
                      {joined && <p className="mt-0.5 text-[11px] text-ink-3">Joined {joined}</p>}
                    </div>
                  </div>
                  {!editing && missing.length > 0 && (
                    <p className="mt-2 text-[11px] leading-snug text-warn bg-warn-soft rounded-md px-2 py-1.5">Still to fill: {missing.join(', ')}</p>
                  )}

                  {/* Details — compact two-column grid */}
                  <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5">
                    <DetailField label="Username">
                      <div className="flex items-center justify-between gap-1">
                        <code className="min-w-0 text-sm font-mono text-ink break-all">{selectedSevak.username}</code>
                        <button onClick={() => handleCopy(selectedSevak.username, selectedSevak.id)} className="text-ink-3 hover:text-brand-700 p-0.5 shrink-0" title="Copy username">
                          {copiedId === selectedSevak.id ? <Check size={14} className="text-ok" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </DetailField>

                    {/* Mobile is the Sevak's password: changed only through Reset password */}
                    <DetailField label="Mobile Number">
                      <span className="text-sm font-mono font-semibold text-ink whitespace-nowrap">{selectedSevak.mobile}</span>
                    </DetailField>

                    <DetailField label="Date of Birth" wide={editing}>
                      {editing ? (
                        <DateOfBirthField value={editForm.dateOfBirth} onChange={v => setEditForm({ ...editForm, dateOfBirth: v })} className={inp} />
                      ) : (
                        selectedSevak.date_of_birth ? (
                          // date and age each stay in one piece; on a narrow screen the age moves to the next line
                          <span className="text-sm font-semibold text-ink">
                            <span className="whitespace-nowrap">{formatDob(selectedSevak.date_of_birth)}</span>
                            {ageFromDob(selectedSevak.date_of_birth) !== null && (
                              <span className="whitespace-nowrap font-medium text-ink-2"> · {ageFromDob(selectedSevak.date_of_birth)} yrs</span>
                            )}
                          </span>
                        ) : <span className="text-sm font-semibold text-ink">-</span>
                      )}
                    </DetailField>

                    <DetailField label="Blood Group">
                      {editing ? (
                        <ThemedSelect value={editForm.bloodGroup} onChange={v => setEditForm({ ...editForm, bloodGroup: v })} options={['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']} placeholder="Select" title="Blood Group" className={inp} />
                      ) : (
                        <span className="text-sm font-semibold text-ink">{selectedSevak.blood_group || '-'}</span>
                      )}
                    </DetailField>

                    <DetailField label="Anniversary" wide={editing}>
                      {editing ? (
                        <DateOfBirthField kind="anniversary" value={editForm.anniversaryDate} onChange={v => setEditForm({ ...editForm, anniversaryDate: v })} className={inp} />
                      ) : selectedSevak.anniversary_date ? (
                        <span className="text-sm font-semibold text-ink">
                          <span className="whitespace-nowrap">{formatDob(selectedSevak.anniversary_date)}</span>
                          {ageFromDob(selectedSevak.anniversary_date) !== null && (
                            <span className="whitespace-nowrap font-medium text-ink-2"> · {ageFromDob(selectedSevak.anniversary_date)} yrs</span>
                          )}
                        </span>
                      ) : <span className="text-sm font-semibold text-ink">-</span>}
                    </DetailField>

                    <DetailField label="Family Emergency Number">
                      {editing ? (
                        <input type="tel" maxLength={10} value={editForm.emergencyNumber} onChange={e => setEditForm({ ...editForm, emergencyNumber: e.target.value.replace(/\D/g, '').slice(0, 10) })} placeholder="10-digit number" className={inp} />
                      ) : (
                        <span className="text-sm font-mono font-semibold text-ink whitespace-nowrap">{selectedSevak.emergency_number || '-'}</span>
                      )}
                    </DetailField>

                    <DetailField label="Emergency Contact Name">
                      {editing ? (
                        <input type="text" maxLength={80} value={editForm.emergencyContactName} onChange={e => setEditForm({ ...editForm, emergencyContactName: e.target.value })} placeholder="Whose number?" className={inp} />
                      ) : (
                        <span className="text-sm font-semibold text-ink break-words">{selectedSevak.emergency_contact_name || '-'}</span>
                      )}
                    </DetailField>

                    <DetailField label="Occupation / Profession" wide>
                      {editing ? (
                        <div className="grid grid-cols-2 gap-2">
                          <ThemedSelect value={editForm.occupation} onChange={v => setEditForm({ ...editForm, occupation: v, occupationDetails: v ? editForm.occupationDetails : '' })} options={[...OCCUPATIONS]} placeholder="Select occupation" title="Occupation" className={inp} />
                          {editForm.occupation && (
                            <input type="text" maxLength={120} value={editForm.occupationDetails} onChange={e => setEditForm({ ...editForm, occupationDetails: e.target.value })} placeholder={editForm.occupation === 'Other' ? 'Specify occupation' : 'Details (optional)'} className={inp} />
                          )}
                        </div>
                      ) : (
                        <span className="text-sm font-semibold text-ink break-words">{selectedSevak.occupation ? (selectedSevak.occupation_details ? `${selectedSevak.occupation} · ${selectedSevak.occupation_details}` : selectedSevak.occupation) : '-'}</span>
                      )}
                    </DetailField>

                    <DetailField label="Alias" wide>
                      {editing ? (
                        <input type="text" maxLength={60} value={editForm.alias} onChange={e => setEditForm({ ...editForm, alias: e.target.value })} placeholder="A name you know them by (optional)" className={inp} />
                      ) : (
                        <span className="text-sm font-semibold text-ink break-words">{selectedSevak.alias || '-'}</span>
                      )}
                    </DetailField>

                    {BRAND.sevakViharPreferences && (editing ? (
                      <div className="col-span-2 space-y-2.5">
                        <ViharPreferencesFields
                          scope={editForm.viharScope}
                          preferences={editForm.sevaPreferences}
                          onChange={({ scope, preferences }) => setEditForm({ ...editForm, viharScope: scope, sevaPreferences: preferences })}
                          selectClassName={inp}
                          labelClassName="block text-[11px] font-bold text-ink-3 uppercase tracking-wider mb-1"
                        />
                      </div>
                    ) : (
                      <>
                        <DetailField label="Vihar Type">
                          <span className="text-sm font-semibold text-ink">{selectedSevak.vihar_scope || '-'}</span>
                        </DetailField>
                        <DetailField label="Seva Preference">
                          <span className="text-sm font-semibold text-ink break-words">{formatSevaPreferences(selectedSevak.seva_preferences) || '-'}</span>
                        </DetailField>
                      </>
                    ))}

                    <DetailField label="Address" wide>
                      {editing ? (
                        <textarea value={editForm.address} onChange={e => setEditForm({ ...editForm, address: e.target.value })} placeholder="Full address" rows={2} className={inp + ' resize-none'} />
                      ) : (
                        <span className="text-sm font-semibold text-ink whitespace-pre-wrap break-words leading-snug">{selectedSevak.address || '-'}</span>
                      )}
                    </DetailField>
                  </div>
                </>
              )}
            </div>

            {/* Modal Actions */}
            <div className="px-4 py-3 border-t border-line bg-surface flex items-center gap-2 flex-wrap">
              {showIdCard ? (
                  <button onClick={() => setShowIdCard(false)} className="w-full h-12 rounded-full text-[15px] font-semibold bg-surface ring-1 ring-inset ring-line hover:bg-white text-ink transition-colors flex justify-center items-center gap-2">
                    <ArrowLeft size={16} /> Back to Details
                  </button>
              ) : editing ? (
                <>
                  <button onClick={() => setEditingId(null)} className="flex-1 h-12 rounded-full text-[15px] font-semibold ring-1 ring-inset ring-line text-ink bg-surface hover:bg-white transition-colors">
                    Cancel
                  </button>
                  <button onClick={handleSaveProfile} disabled={savingId === selectedSevak.id} className="flex-1 h-12 rounded-full text-[15px] font-semibold bg-brand text-ink hover:bg-brand-600 transition-colors flex justify-center items-center gap-1.5 disabled:opacity-60">
                    {savingId === selectedSevak.id ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Save
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => handleDelete(selectedSevak.id, selectedSevak.full_name)} title="Delete Sevak" aria-label="Delete Sevak" className="inline-flex h-11 w-11 items-center justify-center text-err bg-err-soft hover:brightness-95 rounded-full transition-colors shrink-0">
                    <Trash2 size={16} />
                  </button>
                  <button onClick={() => setShowResetPassword(true)} className="flex-1 h-11 px-3 bg-warn-soft text-warn hover:brightness-95 rounded-full transition-colors flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap">
                    <KeyRound size={15} /> Reset password
                  </button>
                  <button onClick={() => setShowIdCard(true)} className="flex-1 h-11 px-3 bg-info-soft text-info hover:brightness-95 rounded-full transition-colors flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap">
                    <Printer size={15} /> ID Card
                  </button>
                  <button onClick={() => startEdit(selectedSevak)} className="flex-1 h-11 px-3 bg-brand hover:bg-brand-600 text-ink rounded-full transition-colors flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap">
                    <Edit2 size={15} /> Edit Profile
                  </button>
                </>
              )}
            </div>
          </>
          );
        })()}
      </Modal>

      {/* Reset password: the Captain sets the Sevak's new mobile number (= their password) */}
      <ResetSevakPasswordModal
        open={showResetPassword && !!selectedSevak}
        sevakId={selectedSevak?.id ?? null}
        sevakName={selectedSevak?.full_name ?? ''}
        onClose={() => setShowResetPassword(false)}
        onDone={(newMobile) => {
          if (selectedSevak) {
            const updated = { ...selectedSevak, mobile: newMobile };
            setSevaks(prev => prev.map(s => s.id === selectedSevak.id ? updated : s));
            setSelectedSevak(updated);
          }
          setShowResetPassword(false);
          showToast('Password reset. Please tell the Sevak to sign in with the new number.', 'success');
        }}
      />

      {/* Delete Confirmation Modal */}
      <Modal open={!!showDeleteModal} onClose={() => setShowDeleteModal(null)} maxWidth="max-w-md">
        {showDeleteModal && (
          <div className="p-6 text-center overflow-y-auto">
            <div className="w-16 h-16 bg-err-soft text-err rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertTriangle size={32} />
            </div>
            <h3 className="display text-[1.75rem] font-bold text-ink mb-2">Delete Sevak?</h3>
            <p className="text-ink-2 mb-6">
              Are you sure you want to delete <span className="font-semibold text-ink">{showDeleteModal.name}</span>?
              This action will clear all their data and cannot be undone.
            </p>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowDeleteModal(null)}
                className="flex-1 h-12 rounded-full text-[15px] font-semibold px-4 bg-surface ring-1 ring-inset ring-line hover:bg-white text-ink transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                className="flex-1 h-12 rounded-full text-[15px] font-semibold px-4 bg-err-solid hover:bg-[#b23736] text-white transition-colors flex items-center justify-center gap-2"
              >
                <Trash2 size={18} />
                Delete
              </button>
            </div>
          </div>
        )}
      </Modal>

    </div>
  );
};

export default AddSevak;
