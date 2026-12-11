import React, { useState, useEffect } from 'react';
import { dataService } from '../services/dataService';
import { 
    Check, X, MessageCircle, RefreshCw, Loader2,
    ChevronDown, ChevronUp, Users, PieChart, 
    ShieldCheck, Building2, LayoutDashboard, Lock,
    Download, FileText, Search, ArrowUpDown, SlidersHorizontal, LogOut, LogIn, Phone,
    Star, Pencil,
} from 'lucide-react';
import { supabase } from '../services/supabase';
import { clearAll as clearRequestCache } from '../services/requestCache';
import ThemedSelect from '../components/ThemedSelect';
import MessageTemplatesEditor from '../components/MessageTemplatesEditor';
import { REVIEW_URL, messageText, setSavedTemplates, useMessageTemplates, type SavedTemplates } from '../services/messageTemplates';
import { getViharYearStartYear } from '../services/viharYear';
import ViharYearSelector, { ALL_TIME } from '../components/ViharYearSelector';
import { useToast } from '../context/ToastContext';
import { BRAND } from '@brand';
import StatusScreen from '../components/StatusScreen';
import SuperAdminDirectoryPanel from '../components/directory/SuperAdminDirectoryPanel';
import RouteDirectoryAdminCard from '../components/RouteDirectoryAdminCard';
import { deliverPdf } from '../services/pdfDelivery';
import SuperAdminPinGate, { isSuperAdminPinVerified, clearSuperAdminPin } from '../components/SuperAdminPinGate';
import Modal from '../components/Modal';

interface RegistrationRequest {
    id: string;
    vihar_group_name: string;
    sangh_name: string;
    captain_name: string;
    vice_captain_name?: string;
    full_address: string;
    city: string;
    town?: string;
    pin_code: string;
    district?: string | null;
    state: string;
    mobile: string;
    email: string;
    password?: string;
    status: 'pending' | 'approved' | 'rejected';
    // Which platform the request came from (null/absent = the original vSeva)
    brand?: string | null;
    created_at: string;
}

interface OrgAdminDetails {
    id: string; // the Captain's account, for "Open as Captain"
    full_name: string;
    mobile: string;
    town: string;
    state: string;
    email: string;
    is_active?: boolean;
}

interface OrgStat {
    org_id: string;
    org_name: string;
    city: string;
    created_at: string;
    total_sevaks: number;
    total_entries: number;
    last_updated: string | null;
    brand?: string;
    captain?: OrgAdminDetails | null;
}

// The last dashboard data, kept for this browser tab so reopening the page shows the table at once while it refreshes
const DASHBOARD_CACHE = 'sa_dashboard_v1';

// Managed Organizations table: sorting and the activity filter.
type OrgSortKey = 'serial' | 'name' | 'sevaks' | 'vihars' | 'activity';
type SortDir = 'asc' | 'desc';
const SORT_OPTIONS: { value: string; label: string }[] = [
    { value: 'activity:desc', label: 'Last Activity: newest first' },
    { value: 'activity:asc', label: 'Last Activity: oldest first' },
    { value: 'serial:asc', label: 'Org ID: first registered' },
    { value: 'serial:desc', label: 'Org ID: latest registered' },
    { value: 'name:asc', label: 'Group Name: A to Z' },
    { value: 'name:desc', label: 'Group Name: Z to A' },
    { value: 'sevaks:desc', label: 'Sevaks: most first' },
    { value: 'sevaks:asc', label: 'Sevaks: fewest first' },
    { value: 'vihars:desc', label: 'Vihars: most first' },
    { value: 'vihars:asc', label: 'Vihars: fewest first' },
];
const ACTIVITY_OPTIONS: { value: string; label: string }[] = [
    { value: '7', label: 'Active in the last 7 days' },
    { value: '30', label: 'Active in the last 30 days' },
    { value: '90', label: 'Active in the last 90 days' },
    { value: 'idle30', label: 'Inactive for 30+ days' },
    { value: 'idle90', label: 'Inactive for 90+ days' },
    { value: 'none', label: 'No activity yet' },
];
const DAY_MS = 24 * 60 * 60 * 1000;
const FILTER_FIELD = 'w-full h-11 px-4 rounded-full bg-white ring-1 ring-inset ring-line text-sm font-medium text-ink outline-none focus:ring-2 focus:ring-ink';

// Platform a request / group belongs to, so the owner can tell SSG applicants from general vSeva ones.
const PLATFORM_LABELS: Record<string, string> = { vseva: 'vSeva', ssg: 'SSG · Shraman Seva Group' };
const platformOf = (brand?: string | null) => brand || 'vseva';

// Opens a WhatsApp chat with the message typed in (the Super Admin still presses Send).
// Phones: wa.me opens the WhatsApp app; computers: whatsapp:// opens WhatsApp Desktop.
const openWhatsApp = (mobile: string, message: string) => {
    const phone = `91${mobile}`;
    const text = encodeURIComponent(message);
    const onPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    window.open(onPhone ? `https://wa.me/${phone}?text=${text}` : `whatsapp://send?phone=${phone}&text=${text}`, '_blank');
};
const platformLabel = (brand?: string | null) => PLATFORM_LABELS[platformOf(brand)] ?? platformOf(brand).toUpperCase();
const PlatformBadge: React.FC<{ brand?: string | null }> = ({ brand }) => {
    const isOther = platformOf(brand) !== 'vseva';
    return (
        <span className={`inline-block ml-2 align-middle px-2 py-0.5 rounded-full text-[11px] font-extrabold tracking-wide border ${isOther ? 'bg-warn-soft text-warn border-amber-300' : 'bg-sunken text-ink-2 border-line'}`}>
            {platformLabel(brand)}
        </span>
    );
};

// Short platform names for the KPI split (the badge above uses the long form).
const SPLIT_LABELS: Record<string, string> = { vseva: 'vSeva', ssg: 'SSG' };

// KPI tile: a solid colour block (Design Core / Lekha wallet-card style). The big number is the total across
// platforms; hover or keyboard focus reveals the split (vSeva | SSG).
const KPI_TONES = {
    lavender: { bg: 'bg-block-lavender', fg: 'text-ink', sub: 'text-ink/70' },
    tea: { bg: 'bg-block-tea', fg: 'text-block-seashell', sub: 'text-block-seashell/75' },
    sky: { bg: 'bg-block-sky', fg: 'text-ink', sub: 'text-ink/65' },
    saffron: { bg: 'bg-brand', fg: 'text-ink', sub: 'text-ink/70' },
} as const;

const KpiTile: React.FC<{
    icon: React.ReactNode;
    tone: keyof typeof KPI_TONES;
    label: string;
    value: string | number;
    split: { brand: string; value: number }[];
    ready: boolean;
    /** optional control under the number, e.g. the Total Vihars period filter */
    control?: React.ReactNode;
}> = ({ icon, tone, label, value, split, ready, control }) => {
    const id = React.useId();
    const t = KPI_TONES[tone];
    const showSplit = ready && split.length > 1;
    return (
        <div
            tabIndex={showSplit ? 0 : undefined}
            aria-describedby={showSplit ? id : undefined}
            className={`group relative flex min-w-0 flex-col rounded-tile px-4 py-4 sm:px-5 sm:py-5 ${t.bg} ${t.fg} outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas`}
        >
            <div className="flex items-start justify-between gap-2">
                <span className={`min-w-0 text-[13px] font-semibold leading-[18px] [overflow-wrap:anywhere] ${t.sub}`}>{label}</span>
                <span className={`shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px] ${t.sub}`}>{icon}</span>
            </div>
            {/* The control (e.g. the Vihar Year picker) sits on the number's row, so this tile is no taller than the
                others; on a narrow tile it wraps below. The split tooltip hides while the control is hovered or in use. */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="display num text-[2.1rem] sm:text-[2.5rem] font-extrabold leading-none">{value}</p>
                {control && <div data-kpi-ctl>{control}</div>}
            </div>
            {showSplit && (
                <div
                    id={id}
                    role="tooltip"
                    className="pointer-events-none absolute left-3 right-3 top-full z-20 mt-2 flex items-stretch overflow-hidden rounded-2xl bg-ink text-block-seashell shadow-nav opacity-0 translate-y-1 transition duration-150 group-hover:opacity-100 group-hover:translate-y-0 group-focus:opacity-100 group-focus:translate-y-0 group-has-[[data-kpi-ctl]:hover]:!opacity-0 group-has-[[data-kpi-ctl]:focus-within]:!opacity-0"
                >
                    {split.map((s, i) => (
                        <div key={s.brand} className={`flex-1 px-3 py-2.5 text-center ${i > 0 ? 'border-l border-white/15' : ''}`}>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-block-seashell/65">{SPLIT_LABELS[s.brand] ?? s.brand.toUpperCase()}</p>
                            <p className="display num text-xl font-extrabold leading-tight">{s.value.toLocaleString()}</p>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

// Server's per-platform headline counts for the KPI tiles: { vseva: {...}, ssg: {...} }
type PlatformTotals = Record<string, { groups: number; sevaks: number; vihars: number; pending: number }>;
// Server's approved-Vihar counts per platform by Vihar Year start year (vy)
type ViharPeriods = Record<string, { vy: Record<string, number> }>;

interface SuperAdminDashboardProps {
    currentUser?: { id: string; full_name: string } | null;
}

const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({ currentUser }) => {
    const [requests, setRequests] = useState<RegistrationRequest[]>([]);
    const [orgStats, setOrgStats] = useState<OrgStat[]>([]);
    // Per-platform headline counts from the server (platform owner only); null = use this page's own rows.
    const [platformTotals, setPlatformTotals] = useState<PlatformTotals | null>(null);
    // Total Vihars is shown per Vihar Year, picked like on the Captain / Sevak pages (current VY by default)
    const [viharPeriods, setViharPeriods] = useState<ViharPeriods | null>(null);
    const [selectedVY, setSelectedVY] = useState(() => getViharYearStartYear());
    const [loading, setLoading] = useState(false);
    const [statsLoading, setStatsLoading] = useState(false);
    const [requestsError, setRequestsError] = useState<'offline' | 'error' | null>(null);
    const [statsError, setStatsError] = useState<'offline' | 'error' | null>(null);
    const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
    const [orgAdmins, setOrgAdmins] = useState<Record<string, OrgAdminDetails>>({});
    const [isPinVerified, setIsPinVerified] = useState(isSuperAdminPinVerified());
    // What this signed-in account may see, decided by the server (never by the client).
    const [scope, setScope] = useState<{ email: string; all: boolean; brands: string[]; owner?: boolean } | null>(null);
    const [accessError, setAccessError] = useState<string | null>(null);
    // WhatsApp messages (Review column, reminder, approval): the saved wording comes with the dashboard request
    useMessageTemplates(false);
    const [editMessages, setEditMessages] = useState(false);
    // Managed Organizations: search, filters and sort
    const [orgSearch, setOrgSearch] = useState('');
    const [platformFilter, setPlatformFilter] = useState('');
    const [stateFilter, setStateFilter] = useState('');
    const [cityFilter, setCityFilter] = useState('');
    const [activityFilter, setActivityFilter] = useState('');
    const [sortKey, setSortKey] = useState<OrgSortKey>('serial');
    const [sortDir, setSortDir] = useState<SortDir>('asc');
    const { showToast } = useToast();
    const [openAs, setOpenAs] = useState<{ org: OrgStat; captain: OrgAdminDetails } | null>(null);
    const [openingAs, setOpeningAs] = useState(false);
    const confirmOpenAs = async () => {
        if (!openAs) return;
        setOpeningAs(true);
        try {
            await dataService.openAsCaptain(openAs.captain.id);
            window.location.href = '/';
        } catch (e: any) {
            showToast(e?.message || 'Could not open this account', 'error');
            setOpeningAs(false);
        }
    };

    // Everything on this page comes from ONE request (super-admin 'dashboard': scope, pending requests, groups with
    // their Captains), so every row shows complete at once instead of Captain details arriving later.
    const applyDashboard = (d: { scope: any; pending: any[]; stats: OrgStat[]; totals?: PlatformTotals | null; viharPeriods?: ViharPeriods | null; templates?: SavedTemplates | null }) => {
        if (d.templates) setSavedTemplates(d.templates);
        setPlatformTotals(d.totals || null);
        setViharPeriods(d.viharPeriods || null);
        setScope(d.scope);
        setRequests(d.pending || []);
        setOrgStats(d.stats || []);
        const admins: Record<string, OrgAdminDetails> = {};
        for (const s of d.stats || []) if (s.captain) admins[s.org_id] = s.captain;
        setOrgAdmins(admins);
    };

    const loadDashboard = async () => {
        setLoading(true);
        setStatsLoading(true);
        setRequestsError(null);
        setStatsError(null);
        try {
            const d = await dataService.getSuperAdminDashboard();
            applyDashboard(d);
            setAccessError(null);
            try { sessionStorage.setItem(DASHBOARD_CACHE, JSON.stringify(d)); } catch { /* storage full or blocked */ }
        } catch (err: any) {
            console.error(err);
            const msg = err?.message || '';
            if (/authori[sz]ed|sign in|session/i.test(msg)) {
                setAccessError(msg || 'Could not verify Super Admin access.');
            } else {
                const kind = navigator.onLine ? 'error' : 'offline';
                setRequestsError(kind);
                setStatsError(kind);
                showToast('Could not load the dashboard', 'error');
            }
        } finally {
            setLoading(false);
            setStatsLoading(false);
        }
    };
    const fetchRequests = loadDashboard;
    const fetchStats = loadDashboard;
    const handleRefresh = loadDashboard;

    useEffect(() => {
        if (!isPinVerified) return;
        // Show this tab's last copy straight away (if any), then load fresh
        try {
            const cached = sessionStorage.getItem(DASHBOARD_CACHE);
            if (cached) applyDashboard(JSON.parse(cached));
        } catch { /* ignore */ }
        loadDashboard();
    }, [isPinVerified]);

    const toggleRow = (id: string) => {
        setExpandedRows(prev => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    };

    // PDF Generation
    const downloadAllRequestsPDF = async () => {
        if (requests.length === 0) {
            showToast("No pending requests to download", "info");
            return;
        }

        // jsPDF + autoTable (~420KB) and the Devanagari font data (~290KB) are
        // only needed for this export action — load on demand instead of
        // bundling them into this page's chunk, which every Super Admin pays
        // for just to open the dashboard.
        const [
            { default: jsPDF },
            { default: autoTable },
            { NotoSansDevanagariBase64 },
        ] = await Promise.all([
            import('jspdf'),
            import('jspdf-autotable'),
            import('../assets/NotoSansDevanagari-Regular'),
        ]);

        const doc = new jsPDF();

        // Add Devanagari font support
        doc.addFileToVFS('NotoSansDevanagari-Regular.ttf', NotoSansDevanagariBase64);
        doc.addFont('NotoSansDevanagari-Regular.ttf', 'NotoSansDevanagari', 'normal');
        
        const img = new Image();
        img.src = BRAND.logo;

        img.onload = async () => {
            requests.forEach((req, index) => {
                if (index > 0) doc.addPage();

                // Add Logo
                doc.addImage(img, 'PNG', 15, 10, 20, 20);

                // Header
                doc.setFont("helvetica", "bold");
                doc.setFontSize(22);
                doc.setTextColor(230, 110, 0); // Saffron
                doc.text(`${BRAND.name} Registration Request`, 40, 20);
                
                doc.setFontSize(10);
                doc.setTextColor(100);
                doc.setFont("helvetica", "normal");
                doc.text(`Request ID: REQ-${req.id.slice(0, 8).toUpperCase()}`, 40, 26);
                doc.text(`Date: ${new Date(req.created_at).toLocaleString()}`, 40, 31);

                doc.setDrawColor(230, 110, 0);
                doc.line(15, 35, 195, 35);

                // Content
                const tableData = [
                    ["Platform", platformLabel(req.brand)],
                    ["Vihar Group Name", req.vihar_group_name],
                    ["Sangh Name", req.sangh_name],
                    ["Captain Name", req.captain_name],
                    ["Vice Captain", req.vice_captain_name || "N/A"],
                    ["Mobile Number", req.mobile],
                    ["Email Address", req.email],
                    ["Full Address", req.full_address],
                    ["City", req.city],
                    ["Town / Area", req.town || "N/A"],
                    ["District", req.district || "N/A"],
                    ["State", req.state],
                    ["Pin Code", req.pin_code]
                ];

                autoTable(doc, {
                    startY: 45,
                    head: [['Field', 'Value']],
                    body: tableData,
                    theme: 'striped',
                    headStyles: { fillColor: [230, 110, 0], font: 'helvetica' },
                    styles: { 
                        fontSize: 11, 
                        cellPadding: 5,
                        font: 'helvetica' // Default to standard Helvetica for English/Numbers
                    },
                    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50, font: 'helvetica' } },
                    didParseCell: (data) => {
                        // Detect Hindi (Devanagari) characters: [\u0900-\u097F]
                        const text = data.cell.text.join(' ');
                        if (/[\u0900-\u097F]/.test(text)) {
                            data.cell.styles.font = 'NotoSansDevanagari';
                        }
                    }
                });

                // Footer
                const finalY = (doc as any).lastAutoTable.finalY + 20;
                doc.setFontSize(10);
                doc.setFont("helvetica", "italic");
                doc.text(`Verified by ${BRAND.name} Central Control System`, 105, finalY, { align: "center" });
                
                // Add page info
                doc.setFontSize(8);
                doc.text(`Page ${index + 1} of ${requests.length}`, 195, 285, { align: "right" });
            });

            await deliverPdf(doc, `${BRAND.shortName}_Pending_Requests_${new Date().toLocaleDateString()}.pdf`);
            showToast("Combined PDF Downloaded", "success");
        };

        img.onerror = () => {
            console.error("Failed to load logo for PDF");
            showToast("Error generating PDF", "error");
        };
    };

    const handleApprove = async (req: RegistrationRequest) => {
        try {
            if (!window.confirm(`Approve ${req.vihar_group_name}${platformOf(req.brand) !== 'vseva' ? ` (${platformLabel(req.brand)})` : ''}? This will create the admin account immediately.`)) return;

            showToast("Creating organization and admin...", "info");

            await dataService.approveOrgAdmin(req.id);

            showToast("Organization Approved & Created!", "success");

            // Wording: services/messageTemplates.ts ('captain_approved')
            const message = messageText('captain_approved', { name: req.captain_name, group: req.vihar_group_name, username: req.email, password: req.mobile });
            const waLink = `https://wa.me/91${req.mobile}?text=${encodeURIComponent(message)}`;
            window.open(waLink, '_blank');


            setRequests(prev => prev.filter(r => r.id !== req.id));
            fetchStats();

        } catch (err: any) {
            console.error(err);
            showToast(err.message || "Failed to approve organization", "error");
        }
    };

    const handleReject = async (id: string) => {
        if (!window.confirm("Are you sure you want to reject this request?")) return;
        updateStatus(id, 'rejected');
    };

    const updateStatus = async (id: string, status: 'approved' | 'rejected') => {
        try {
            await dataService.rejectRegistrationRequest(id);

            showToast(`Request marked as ${status}`, "success");
            setRequests(prev => prev.filter(r => r.id !== id));
        } catch (err) {
            showToast("Failed to update status", "error");
        }
    };

    // Calculate Global Totals
    const pendingRequests = requests.length;

    // KPI tiles: the combined total across platforms (vSeva + SSG), with each part shown on hover / focus.
    // The platform owner gets every platform's counts from the server (this site's table still lists only its own
    // groups); anyone else sees the totals of the groups on this page.
    type Kpi = 'groups' | 'sevaks' | 'vihars' | 'pending';
    const splitBrands = !scope || scope.all ? ['vseva', 'ssg'] : scope.brands.map(b => platformOf(b));
    const localSplit = (kpi: Kpi) => splitBrands.map(b => {
        const orgs = orgStats.filter(s => platformOf(s.brand) === b);
        const value = kpi === 'groups' ? orgs.length
            : kpi === 'sevaks' ? orgs.reduce((acc, s) => acc + s.total_sevaks, 0)
            : kpi === 'vihars' ? orgs.reduce((acc, s) => acc + s.total_entries, 0)
            : requests.filter(r => platformOf(r.brand) === b).length;
        return { brand: b, value };
    });
    const kpiSplit = (kpi: Kpi) => platformTotals
        ? ['vseva', 'ssg', ...Object.keys(platformTotals).filter(b => b !== 'vseva' && b !== 'ssg')]
            .filter(b => platformTotals[b])
            .map(b => ({ brand: b, value: platformTotals[b][kpi] }))
        : localSplit(kpi);
    const sumOf = (split: { value: number }[]) => split.reduce((acc, s) => acc + s.value, 0);
    const orgsSplit = kpiSplit('groups');
    const sevaksSplit = kpiSplit('sevaks');
    // Total Vihars for the selected Vihar Year (from the server's per-VY counts), or all time.
    const currentVY = getViharYearStartYear();
    const allTimeVihars = kpiSplit('vihars');
    const entriesSplit = viharPeriods && selectedVY !== ALL_TIME
        ? allTimeVihars.map(({ brand }) => ({ brand, value: viharPeriods[brand]?.vy?.[selectedVY] || 0 }))
        : allTimeVihars;
    const pendingSplit = kpiSplit('pending');
    const totalOrgs = sumOf(orgsSplit);
    const totalSevaks = sumOf(sevaksSplit);
    const totalEntries = sumOf(entriesSplit);
    const totalPending = sumOf(pendingSplit);

    // Serial badges (VS1, VS2… / SSG1…) are numbered within each brand so adding a group
    // to one brand never renumbers another brand's groups.
    const ID_PREFIX: Record<string, string> = { vseva: 'VS', ssg: 'SSG' };
    const sortedStats = [...orgStats].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const serialById = new Map<string, string>();
    const serialCounters: Record<string, number> = {};
    sortedStats.forEach(s => {
        const b = s.brand || 'vseva';
        serialCounters[b] = (serialCounters[b] || 0) + 1;
        serialById.set(s.org_id, `${ID_PREFIX[b] ?? b.toUpperCase()}${serialCounters[b]}`);
    });
    const serialIndex = new Map(sortedStats.map((s, i) => [s.org_id, i]));

    // Managed Organizations: options for the filters come from the groups themselves
    const uniqueSorted = (values: (string | undefined | null)[]) =>
        [...new Set(values.map(v => (v || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const stateOptions = uniqueSorted(orgStats.map(s => orgAdmins[s.org_id]?.state));
    const cityOptions = uniqueSorted(orgStats.map(s => s.city));
    const platformOptions = uniqueSorted(orgStats.map(s => platformOf(s.brand))).map(b => ({ value: b, label: platformLabel(b) }));

    const lastActivityMs = (s: OrgStat) => (s.last_updated ? new Date(s.last_updated).getTime() : 0);
    const matchesActivity = (s: OrgStat) => {
        if (!activityFilter) return true;
        const last = lastActivityMs(s);
        const daysIdle = last ? (Date.now() - last) / DAY_MS : Infinity;
        switch (activityFilter) {
            case 'none': return !last;
            case 'idle30': return daysIdle >= 30;
            case 'idle90': return daysIdle >= 90;
            default: return daysIdle <= Number(activityFilter);
        }
    };
    const searchTerm = orgSearch.trim().toLowerCase();
    const matchesSearch = (s: OrgStat) => {
        if (!searchTerm) return true;
        const a = orgAdmins[s.org_id];
        return [serialById.get(s.org_id), s.org_name, s.city, a?.full_name, a?.mobile, a?.email, a?.town, a?.state]
            .some(v => (v || '').toLowerCase().includes(searchTerm));
    };
    const compareOrgs = (x: OrgStat, y: OrgStat) => {
        switch (sortKey) {
            case 'name': return x.org_name.localeCompare(y.org_name);
            case 'sevaks': return x.total_sevaks - y.total_sevaks;
            case 'vihars': return x.total_entries - y.total_entries;
            // No activity counts as the oldest
            case 'activity': return lastActivityMs(x) - lastActivityMs(y);
            default: return (serialIndex.get(x.org_id) ?? 0) - (serialIndex.get(y.org_id) ?? 0);
        }
    };
    const visibleStats = sortedStats
        .filter(s => (!platformFilter || platformOf(s.brand) === platformFilter)
            && (!stateFilter || (orgAdmins[s.org_id]?.state || '').trim() === stateFilter)
            && (!cityFilter || (s.city || '').trim() === cityFilter)
            && matchesActivity(s)
            && matchesSearch(s))
        // ties keep the Org ID order
        .sort((x, y) => (sortDir === 'asc' ? 1 : -1) * compareOrgs(x, y) || (serialIndex.get(x.org_id) ?? 0) - (serialIndex.get(y.org_id) ?? 0));
    const activeFilterCount = [orgSearch.trim(), platformFilter, stateFilter, cityFilter, activityFilter].filter(Boolean).length;
    const clearOrgFilters = () => {
        setOrgSearch(''); setPlatformFilter(''); setStateFilter(''); setCityFilter(''); setActivityFilter('');
    };
    // Clicking a column header sorts by it; clicking it again flips the direction.
    const sortBy = (key: OrgSortKey) => {
        if (sortKey === key) { setSortDir(d => (d === 'asc' ? 'desc' : 'asc')); return; }
        setSortKey(key);
        setSortDir(key === 'name' || key === 'serial' ? 'asc' : 'desc');
    };
    const sortHeader = (k: OrgSortKey, label: string, className = '') => {
        const active = sortKey === k;
        return (
            <th className={`px-3 py-2.5 ${className}`} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button type="button" onClick={() => sortBy(k)} className={`inline-flex items-center gap-1 uppercase font-semibold tracking-wider hover:text-ink ${active ? 'text-ink underline underline-offset-4 decoration-2' : ''}`} title={`Sort by ${label}`}>
                    {label}
                    {active ? (sortDir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : <ArrowUpDown size={11} className="opacity-40" />}
                </button>
            </th>
        );
    };

    if (!isPinVerified) {
        return <SuperAdminPinGate onVerified={() => setIsPinVerified(true)} />;
    }

    if (accessError) {
        return (
            <div className="min-h-dvh flex items-center justify-center bg-canvas p-6">
                <div className="max-w-md w-full bg-surface rounded-card ring-1 ring-inset ring-line p-8 text-center">
                    <div className="w-14 h-14 rounded-full bg-err-soft text-err flex items-center justify-center mx-auto mb-4"><Lock size={26} /></div>
                    <h1 className="display text-[1.75rem] font-extrabold text-ink mb-2">Access not available</h1>
                    <p className="text-sm text-ink-2 mb-6">{accessError}</p>
                    <a href="/" className="inline-flex h-11 items-center px-5 rounded-full bg-brand text-ink text-[15px] font-medium hover:bg-brand-600">Back to home</a>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-dvh bg-canvas px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
            <div className="max-w-7xl mx-auto space-y-10 animate-core-rise">
                {/* Header */}
                <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0">
                        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium text-ink-2">
                            <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-3 text-[13px] font-semibold text-block-seashell">
                                <ShieldCheck size={14} aria-hidden /> Super Admin
                            </span>
                            {scope && <span className="inline-flex h-7 items-center rounded-full bg-sunken px-3 text-[13px] font-semibold text-ink-2">{scope.all ? 'All brands' : scope.brands.map(b => b.toUpperCase()).join(', ')}</span>}
                        </div>
                        <h1 className="display text-[2.1rem] sm:text-5xl font-extrabold text-ink">{BRAND.name} Central Control</h1>
                        <p className="mt-2 text-[15px] text-ink-2">
                            {scope && !scope.all && !scope.owner ? 'Monitoring and onboarding for your groups' : 'Global monitoring and organization lifecycle management'}
                        </p>
                    </div>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <button
                            type="button"
                            onClick={handleRefresh}
                            className="flex-1 sm:flex-initial inline-flex h-11 items-center justify-center gap-2 rounded-full bg-surface px-5 text-[15px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-white transition-colors active:translate-y-px"
                        >
                            <RefreshCw size={17} className={(loading || statsLoading) ? "animate-spin" : ""} />
                            Refresh data
                        </button>
                        <button
                            type="button"
                            onClick={() => { clearSuperAdminPin(); setIsPinVerified(false); }}
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink ring-1 ring-inset ring-line hover:bg-white transition-transform active:scale-95"
                            title="Lock Dashboard"
                            aria-label="Lock Dashboard"
                        >
                            <Lock size={18} />
                        </button>
                        <button
                            type="button"
                            onClick={async () => { clearSuperAdminPin(); try { sessionStorage.removeItem(DASHBOARD_CACHE); } catch { /* ignore */ } await supabase.auth.signOut(); clearRequestCache(); window.location.href = '/super-admin'; }}
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-block-seashell hover:bg-[#33322f] transition-transform active:scale-95"
                            title={scope?.email ? `Sign out (${scope.email})` : 'Sign out'}
                            aria-label="Sign out"
                        >
                            <LogOut size={18} />
                        </button>
                    </div>
                </header>

                {/* Stats Overview: totals across vSeva + SSG; hover or focus a tile for the split */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <KpiTile icon={<Building2 />} tone="lavender" label="Active Groups"
                        value={statsLoading ? '...' : statsError ? '—' : totalOrgs} split={orgsSplit} ready={!statsLoading && !statsError} />
                    <KpiTile icon={<Users />} tone="tea" label="Global Sevaks"
                        value={statsLoading ? '...' : statsError ? '—' : totalSevaks} split={sevaksSplit} ready={!statsLoading && !statsError} />
                    <KpiTile icon={<LayoutDashboard />} tone="sky" label="Total Vihars"
                        control={viharPeriods && (
                            <ViharYearSelector selectedStartYear={selectedVY} currentStartYear={currentVY} onChange={setSelectedVY} allTime />
                        )}
                        value={statsLoading ? '...' : statsError ? '—' : totalEntries} split={entriesSplit} ready={!statsLoading && !statsError} />
                    <KpiTile icon={<PieChart />} tone="saffron" label="Pending Approvals"
                        value={loading ? '...' : requestsError ? '—' : totalPending} split={pendingSplit} ready={!loading && !requestsError} />
                </div>

                {/* Registration Requests Table */}
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                            <h2 className="display text-2xl sm:text-[1.75rem] font-bold text-ink">Pending Organization Requests</h2>
                            {pendingRequests > 0 && (
                                <span className="inline-flex h-7 items-center whitespace-nowrap rounded-full bg-brand px-3 text-[13px] font-semibold text-ink">
                                    {pendingRequests} New
                                </span>
                            )}
                        </div>
                        {requests.length > 0 && (
                            <button
                                onClick={downloadAllRequestsPDF}
                                className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full bg-surface px-4 text-sm font-medium text-ink ring-1 ring-inset ring-line hover:bg-white transition-colors active:translate-y-px"
                            >
                                <Download size={16} /> Download All (PDF)
                            </button>
                        )}
                    </div>
                    <div className="bg-surface rounded-card ring-1 ring-inset ring-line overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[720px] text-left">
                                <thead className="bg-brand [&_th]:bg-brand text-ink/75 text-[11px] uppercase font-semibold tracking-wider">
                                    <tr>
                                        <th className="p-5 w-10"></th>
                                        <th className="p-5">Date</th>
                                        <th className="p-5">Vihar Group Name</th>
                                        <th className="p-5">Captain</th>
                                        <th className="p-5">Mobile</th>
                                        <th className="p-5 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-line">
                                    {requests.length > 0 ? requests.map(req => (
                                        <React.Fragment key={req.id}>
                                            <tr className="hover:bg-canvas/70 transition-colors">
                                                <td className="p-5">
                                                    <button onClick={() => toggleRow(req.id)} className="w-9 h-9 rounded-full ring-1 ring-inset ring-line hover:bg-sunken flex items-center justify-center text-ink-2 hover:text-ink transition-colors"
                                                        aria-label={expandedRows.has(req.id) ? 'Hide details' : 'Show details'}>
                                                        {expandedRows.has(req.id) ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                                                    </button>
                                                </td>
                                                <td className="p-5 text-sm text-ink-2 font-medium">
                                                    {new Date(req.created_at).toLocaleDateString()}
                                                </td>
                                                <td className="p-5 font-bold text-ink">
                                                    {req.vihar_group_name}
                                                    {scope?.all && <PlatformBadge brand={req.brand} />}
                                                </td>
                                                <td className="p-5 text-sm text-ink font-medium">
                                                    {req.captain_name}
                                                </td>
                                                <td className="p-5 text-sm text-ink-2">
                                                    {req.mobile}
                                                </td>
                                                <td className="p-5 text-right">
                                                    <div className="flex items-center justify-end gap-3">
                                                        <button
                                                            onClick={() => handleApprove(req)}
                                                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-block-tea px-4 text-[13px] font-semibold text-block-seashell hover:bg-[#1c4d45] transition-transform active:translate-y-px"
                                                        >
                                                            <Check size={14} /> Approve
                                                        </button>
                                                        <button
                                                            onClick={() => handleReject(req.id)}
                                                            className="w-9 h-9 flex items-center justify-center rounded-full ring-1 ring-inset ring-line text-ink-2 hover:text-err hover:bg-err-soft hover:ring-transparent transition-colors"
                                                            title="Reject"
                                                            aria-label="Reject"
                                                        >
                                                            <X size={17} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                            {expandedRows.has(req.id) && (
                                                <tr className="bg-canvas">
                                                    <td colSpan={6} className="p-8">
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-8 text-sm">
                                                            <div className="space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">Sangh Name</span>
                                                                <span className="text-ink font-bold">{req.sangh_name}</span>
                                                            </div>
                                                            <div className="space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">Vice Captain</span>
                                                                <span className="text-ink font-bold">{req.vice_captain_name || '-'}</span>
                                                            </div>
                                                            <div className="space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">Email Address</span>
                                                                <span className="text-ink font-bold">{req.email}</span>
                                                            </div>
                                                            <div className="space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">Location Status</span>
                                                                <span className="text-ink font-bold">{req.city}, {req.state}</span>
                                                            </div>
                                                            <div className="space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">Town / Area</span>
                                                                <span className="text-ink font-bold">{req.town || '-'}</span>
                                                            </div>
                                                            <div className="col-span-1 sm:col-span-2 space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">Full Postal Address</span>
                                                                <span className="text-ink font-bold">{req.full_address}</span>
                                                            </div>
                                                            <div className="space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">Pin Code</span>
                                                                <span className="text-ink font-bold">{req.pin_code}</span>
                                                            </div>
                                                            <div className="space-y-1">
                                                                <span className="block text-ink-3 font-bold text-[11px] uppercase tracking-wider">District / State</span>
                                                                <span className="text-ink font-bold">{[req.district, req.state].filter(Boolean).join(', ') || '-'}</span>
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    )) : (
                                        <tr>
                                            <td colSpan={6} className="p-20 text-center">
                                                {loading ? (
                                                    <div className="flex flex-col items-center gap-3">
                                                        <Loader2 className="animate-spin text-brand-700" size={32} />
                                                        <span className="text-ink-2 font-medium">Fetching requests...</span>
                                                    </div>
                                                ) : requestsError ? (
                                                    <StatusScreen variant={requestsError} onRetry={fetchRequests} compact bare />
                                                ) : (
                                                    <div className="space-y-2">
                                                        <p className="text-ink-3 text-lg font-medium display">All clear!</p>
                                                        <p className="text-ink-3 text-sm">No pending organization requests discovered.</p>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* Current Groups / Activity Status Table */}
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="display text-2xl sm:text-[1.75rem] font-bold text-ink">Managed Organizations</h2>
                        {scope?.owner && (
                            <button type="button" onClick={() => setEditMessages(true)} className="inline-flex h-10 items-center gap-2 rounded-full bg-surface px-4 text-[14px] font-semibold text-ink ring-1 ring-inset ring-line hover:bg-sunken/60">
                                <Pencil size={15} aria-hidden="true" /> Edit WhatsApp messages
                            </button>
                        )}
                    </div>

                    {/* Search, filters and sort */}
                    <div className="bg-surface rounded-card ring-1 ring-inset ring-line p-4 md:p-5 space-y-3">
                        <div className="flex flex-col md:flex-row gap-3">
                            <label className="relative flex-1">
                                <span className="sr-only">Search groups</span>
                                <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden />
                                <input
                                    type="search"
                                    value={orgSearch}
                                    onChange={e => setOrgSearch(e.target.value)}
                                    placeholder="Search by group, Org ID, Captain, mobile, email, town, city or state"
                                    className="w-full h-11 pl-11 pr-4 rounded-full bg-white ring-1 ring-inset ring-line text-[15px] text-ink placeholder:text-ink-3/70 outline-none focus:ring-2 focus:ring-ink"
                                />
                            </label>
                            <div className="md:w-72 flex items-center gap-2">
                                <ArrowUpDown size={16} className="shrink-0 text-ink-3" aria-hidden />
                                <ThemedSelect
                                    value={`${sortKey}:${sortDir}`}
                                    onChange={v => { const [k, d] = v.split(':'); setSortKey(k as OrgSortKey); setSortDir(d as SortDir); }}
                                    options={SORT_OPTIONS}
                                    placeholder="Sort by"
                                    title="Sort groups by"
                                    clearable={false}
                                    className={FILTER_FIELD}
                                />
                            </div>
                        </div>
                        <div className={`grid grid-cols-2 ${scope?.all ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3`}>
                            {scope?.all && (
                                <ThemedSelect value={platformFilter} onChange={setPlatformFilter} options={platformOptions} placeholder="All platforms" title="Platform" className={FILTER_FIELD} />
                            )}
                            <ThemedSelect value={stateFilter} onChange={setStateFilter} options={stateOptions} placeholder="All states" title="State" className={FILTER_FIELD} />
                            <ThemedSelect value={cityFilter} onChange={setCityFilter} options={cityOptions} placeholder="All cities" title="City" className={FILTER_FIELD} />
                            <ThemedSelect value={activityFilter} onChange={setActivityFilter} options={ACTIVITY_OPTIONS} placeholder="Any activity" title="Last Activity" className={FILTER_FIELD} />
                        </div>
                        <div className="flex items-center justify-between gap-3 text-xs text-ink-2">
                            <span className="inline-flex items-center gap-1.5">
                                <SlidersHorizontal size={13} />
                                Showing <b className="text-ink">{visibleStats.length}</b> of {orgStats.length} groups
                            </span>
                            {activeFilterCount > 0 && (
                                <button type="button" onClick={clearOrgFilters} className="font-bold text-brand-700 hover:underline underline-offset-2">
                                    Clear filters ({activeFilterCount})
                                </button>
                            )}
                        </div>
                    </div>

                    {/* One compact row per group: everything readable at a glance (fixed column widths; long text wraps
                        inside its cell, emails are cut with the full address on hover) */}
                    <div className="bg-surface rounded-card ring-1 ring-inset ring-line overflow-hidden">
                        {/* The rows scroll inside this box (header stays pinned), so the page around it doesn't move */}
                        <div className="overflow-auto overscroll-contain max-h-[min(70vh,640px)]">
                            <table className={`w-full ${REVIEW_URL ? 'min-w-[1100px]' : 'min-w-[980px]'} table-fixed text-left text-[13px]`}>
                                <colgroup>
                                    <col className="w-[70px]" />
                                    <col />
                                    <col className="w-[26%]" />
                                    <col className="w-[76px]" />
                                    <col className="w-[76px]" />
                                    <col className="w-[124px]" />
                                    {REVIEW_URL && <col className="w-[120px]" />}
                                    <col className="w-[230px]" />
                                </colgroup>
                                <thead className="sticky top-0 z-10 bg-brand [&_th]:bg-brand text-ink/75 text-[11px] uppercase font-semibold tracking-wider">
                                    <tr>
                                        {sortHeader('serial', 'ID')}
                                        {sortHeader('name', 'Group')}
                                        <th className="px-3 py-2.5">Captain</th>
                                        {sortHeader('sevaks', 'Sevaks', 'text-center')}
                                        {sortHeader('vihars', 'Vihars', 'text-center')}
                                        {sortHeader('activity', 'Last activity')}
                                        {REVIEW_URL && <th className="px-3 py-2.5 text-center">Review</th>}
                                        <th className="px-3 py-2.5 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-line">
                                    {visibleStats.length > 0 ? visibleStats.map((stat) => {
                                        const admin = orgAdmins[stat.org_id];
                                        const place = [admin?.town, stat.city, admin?.state].filter(Boolean).join(', ');
                                        const last = stat.last_updated ? new Date(stat.last_updated) : null;
                                        const daysAgo = last ? Math.floor((Date.now() - last.getTime()) / DAY_MS) : null;
                                        return (
                                            <tr key={stat.org_id} className="align-middle hover:bg-canvas/70 transition-colors">
                                                <td className="px-3 py-2">
                                                    <span className="num inline-flex h-6 items-center justify-center px-2.5 rounded-full text-[11px] font-bold tracking-wide bg-brand text-ink select-all">
                                                        {serialById.get(stat.org_id)}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2 min-w-0">
                                                    <p className="m-0 font-bold text-ink leading-snug [overflow-wrap:anywhere]">
                                                        {stat.org_name}
                                                        {scope?.all && <PlatformBadge brand={stat.brand} />}
                                                    </p>
                                                    {place && <p className="m-0 text-[12px] text-ink-3 leading-snug truncate" title={place}>{place}</p>}
                                                </td>
                                                <td className="px-3 py-2 min-w-0">
                                                    <p className="m-0 font-semibold text-ink leading-snug truncate" title={admin?.full_name}>{admin?.full_name || '-'}</p>
                                                    <p className="m-0 text-[12px] text-ink-2 leading-snug truncate">
                                                        {admin?.mobile && <span className="font-mono">{admin.mobile}</span>}
                                                        {admin?.mobile && admin?.email && <span className="text-ink-3"> · </span>}
                                                        {admin?.email && <a href={`mailto:${admin.email}`} title={admin.email} className="hover:text-brand-700 hover:underline underline-offset-2">{admin.email}</a>}
                                                    </p>
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    <span className="num inline-flex h-6 min-w-[2.5rem] items-center justify-center px-2 bg-ok-soft text-ok text-xs font-bold rounded-full">{stat.total_sevaks}</span>
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    <span className="num inline-flex h-6 min-w-[2.5rem] items-center justify-center px-2 bg-info-soft text-info text-xs font-bold rounded-full">{stat.total_entries}</span>
                                                </td>
                                                <td className="px-3 py-2 whitespace-nowrap">
                                                    {last ? (
                                                        <>
                                                            <p className="m-0 font-medium text-ink leading-snug">{daysAgo === 0 ? 'Today' : daysAgo === 1 ? 'Yesterday' : `${daysAgo} days ago`}</p>
                                                            <p className="m-0 text-[11px] text-ink-3 leading-snug">{last.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                                                        </>
                                                    ) : <span className="text-ink-3 italic">No activity</span>}
                                                </td>
                                                {/* Ask the Captain for a Play Store review (this app's own groups only: SSG has no listing) */}
                                                {REVIEW_URL && (
                                                    <td className="px-3 py-2 text-center">
                                                        {admin?.mobile && platformOf(stat.brand) === BRAND.id ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => openWhatsApp(admin.mobile, messageText('review', { name: admin.full_name || 'Captain', group: stat.org_name, vihars: stat.total_entries }))}
                                                                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#25D366]/15 px-3 text-xs font-semibold text-[#0F6B3A] ring-1 ring-inset ring-[#25D366]/40 transition hover:bg-[#25D366]/25 active:scale-95"
                                                                title="Ask for a Google Play review on WhatsApp"
                                                                aria-label={`Ask ${admin.full_name || 'the Captain'} for a Google Play review on WhatsApp`}
                                                            >
                                                                <Star size={14} aria-hidden="true" /> Ask
                                                            </button>
                                                        ) : <span className="text-ink-3">-</span>}
                                                    </td>
                                                )}
                                                <td className="px-3 py-2">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        {admin?.mobile && (
                                                            <>
                                                                <button
                                                                    onClick={() => {
                                                                        const message = messageText('activity_reminder', {
                                                                            name: admin.full_name || 'Captain',
                                                                            group: stat.org_name,
                                                                            last_activity: stat.last_updated ? new Date(stat.last_updated).toLocaleDateString() : 'None',
                                                                        });
                                                                        openWhatsApp(admin.mobile, message);
                                                                    }}
                                                                    className="inline-flex h-9 w-9 items-center justify-center bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-full transition-transform active:scale-95"
                                                                    title="Send WhatsApp reminder"
                                                                    aria-label={`Send WhatsApp reminder to ${admin.full_name || 'the Captain'}`}
                                                                >
                                                                    <MessageCircle size={15} />
                                                                </button>
                                                                <a
                                                                    href={`tel:+91${admin.mobile}`}
                                                                    className="inline-flex h-9 w-9 items-center justify-center bg-surface ring-1 ring-inset ring-line hover:bg-white text-ink rounded-full transition-transform active:scale-95"
                                                                    title={`Call ${admin.mobile}`}
                                                                    aria-label={`Call ${admin.full_name || 'the Captain'}`}
                                                                >
                                                                    <Phone size={15} />
                                                                </a>
                                                            </>
                                                        )}
                                                        {admin?.id && admin.is_active !== false && (
                                                            <button
                                                                onClick={() => setOpenAs({ org: stat, captain: admin })}
                                                                className="inline-flex h-9 items-center gap-1.5 px-3.5 bg-brand hover:bg-brand-600 text-ink text-xs font-semibold rounded-full whitespace-nowrap transition-transform active:translate-y-px"
                                                                title={`Open ${stat.org_name} as its Captain`}
                                                            >
                                                                <LogIn size={14} /> Open as Captain
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    }) : (
                                        <tr>
                                            <td colSpan={REVIEW_URL ? 8 : 7} className="p-16 text-center">
                                                {statsLoading ? (
                                                    <div className="flex flex-col items-center gap-3">
                                                        <Loader2 className="animate-spin text-info" size={28} />
                                                        <span className="text-ink-2 font-medium">Loading groups…</span>
                                                    </div>
                                                ) : statsError ? (
                                                    <StatusScreen variant={statsError} onRetry={fetchStats} compact bare />
                                                ) : orgStats.length > 0 ? (
                                                    <div className="space-y-2">
                                                        <p className="text-ink-2 font-medium">No groups match these filters.</p>
                                                        <button type="button" onClick={clearOrgFilters} className="text-sm font-bold text-brand-700 hover:underline underline-offset-2">Clear filters</button>
                                                    </div>
                                                ) : "No active groups found"}
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {scope?.owner && <MessageTemplatesEditor open={editMessages} onClose={() => setEditMessages(false)} />}

                {/* Open as Captain: ask first, in the page */}
                <Modal open={!!openAs} onClose={() => !openingAs && setOpenAs(null)} maxWidth="max-w-md" className="p-6">
                    {openAs && (
                        <div>
                            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><LogIn size={22} /></div>
                            <h2 className="display text-[1.5rem] font-extrabold text-ink">Open as Captain?</h2>
                            <p className="mt-2 text-sm text-ink-2 leading-relaxed">
                                You will be signed in as <b className="text-ink">{openAs.captain.full_name}</b> ({openAs.org.org_name}) in this browser and
                                leave Super Admin. Their password is not changed, and this is recorded. To come back, sign out and open /super-admin.
                            </p>
                            <div className="mt-5 flex gap-2">
                                <button
                                    onClick={confirmOpenAs}
                                    disabled={openingAs}
                                    className="flex-1 inline-flex items-center justify-center gap-2 h-11 rounded-full bg-brand text-ink font-semibold hover:bg-brand-600 disabled:opacity-60"
                                >
                                    {openingAs ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />} Open account
                                </button>
                                <button
                                    onClick={() => setOpenAs(null)}
                                    disabled={openingAs}
                                    className="flex-1 h-11 rounded-full bg-surface ring-1 ring-inset ring-line text-ink font-semibold hover:bg-sunken/60 disabled:opacity-60"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )}
                </Modal>

                {/* Public Vihar route directory (vSeva website) — publish / refresh */}
                {scope?.owner && BRAND.id === 'vseva' && <RouteDirectoryAdminCard />}

                {/* Public Community Directory — pending listings/edits review */}
                {scope?.owner && BRAND.showsDirectoryAdmin && <SuperAdminDirectoryPanel currentUser={currentUser} />}

            </div>
        </div>
    );
};

export default SuperAdminDashboard;

