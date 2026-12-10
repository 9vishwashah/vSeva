import React, { useState, useEffect, useRef } from 'react';
import ThemedSelect from './ThemedSelect';
import DateOfBirthField from './DateOfBirthField';
import { isValidDob } from '../services/dateOfBirth';
import { BRAND } from '@brand';
import { UserProfile, UserRole, Organization, SevaPreference } from '../types';
import { getMissingProfileFields, getProfileCompletion } from '../services/profileCompletion';
import ViharPreferencesFields from './ViharPreferencesFields';
import { dataService } from '../services/dataService';
import { Printer, ArrowLeft, Check, Loader2, Bell, BellOff, AlertTriangle, CreditCard, LogOut, Camera, BadgeCheck, CalendarDays, ChevronRight, Pencil } from 'lucide-react';
import IDCardBadge from './IDCardBadge';
import Avatar from './Avatar';
import AvatarCropModal from './AvatarCropModal';
import { useToast } from '../context/ToastContext';
import { getViharYearBounds } from '../services/viharYear';
import SosButton from './SosButton';
import ChangePasswordCard from './ChangePasswordCard';
import SankalpSettingsCard from './SankalpSettingsCard';
import ReminderSettingsCard from './ReminderSettingsCard';
import WhatsAppOptInCard from './WhatsAppOptInCard';
import { PUSH_ENABLED, getNativeOneSignal } from '../services/oneSignalService';
import { OCCUPATIONS } from '../services/occupations';
import { getAccountBadge } from '../services/specialAccounts';

const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5MB

interface ProfileSectionProps {
    user: UserProfile;
    orgDetails: Organization | null;
    onProfileUpdated?: () => Promise<void>;
    onLogout?: () => void;
    onOpenSos?: (sosId: string) => void;
    onOpenAbout?: () => void;
}

const BLOOD_GROUPS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

const fieldLabelClass = "text-[11px] font-bold text-ink-2 uppercase tracking-wider block mb-1.5";
const fieldInputClass = "w-full py-2.5 px-3.5 rounded-xl bg-sunken/60 border-none outline-none focus:ring-2 focus:ring-brand font-semibold text-ink text-sm";

const ProfileSection: React.FC<ProfileSectionProps> = ({ user, orgDetails, onProfileUpdated, onLogout, onOpenSos, onOpenAbout }) => {
    // The group's name. If the group's details have not loaded (slow network, or a read the database refused),
    // ask the public profile lookup, which always returns the group name; never show the group's internal ID.
    const [fallbackOrg, setFallbackOrg] = useState<{ name: string; city?: string | null } | null>(null);
    useEffect(() => {
        if (orgDetails?.name || !user.username) return;
        let alive = true;
        dataService.getPublicProfile(user.username)
            .then((p: any) => { if (alive && p?.org_name) setFallbackOrg({ name: p.org_name, city: p.org_city }); })
            .catch(() => undefined);
        return () => { alive = false; };
    }, [orgDetails?.name, user.username]);
    const orgName = orgDetails?.name || fallbackOrg?.name || '';
    // A Sevak sees who their Captain is (read-only).
    const [myCaptain, setMyCaptain] = useState('');
    useEffect(() => {
        if (user.role === UserRole.SEVAK) dataService.getMyCaptainName().then(setMyCaptain);
    }, [user.role, user.organization_id]);
    const currentVY = getViharYearBounds();
    const { showToast } = useToast();
    const [showIdCard, setShowIdCard] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatar_url ?? null);
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [cropFile, setCropFile] = useState<File | null>(null);
    const avatarInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        dataService.getAvatarUrl(user.id).then(url => { if (url) setAvatarUrl(url); });
    }, [user.id]);

    const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // allow picking the same file again later
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            showToast('Please choose an image file', 'error');
            return;
        }
        if (file.size > MAX_AVATAR_BYTES) {
            showToast('Image is too large — please choose one under 5MB', 'error');
            return;
        }

        setCropFile(file);
    };

    const handleCropConfirm = async (blob: Blob) => {
        setCropFile(null);
        setUploadingAvatar(true);
        try {
            const croppedFile = new File([blob], 'avatar.jpg', { type: 'image/jpeg' });
            const url = await dataService.uploadAvatar(user.id, croppedFile);
            setAvatarUrl(url);
            showToast('Profile photo updated!', 'success');
            if (onProfileUpdated) await onProfileUpdated();
        } catch (err: any) {
            console.error('Avatar upload failed', err);
            showToast(err.message || 'Failed to upload photo. Has scripts/add_avatar_url.sql been run?', 'error');
        } finally {
            setUploadingAvatar(false);
        }
    };

    // Every field here is the current user editing their OWN profile — there's no
    // "ask your captain" case: an admin has no one above them to ask, so this is
    // editable for every role, not just sevaks.
    const [editForm, setEditForm] = useState({
        date_of_birth: user.date_of_birth || '',
        anniversary_date: user.anniversary_date || '',
        blood_group: user.blood_group || '',
        emergency_number: user.emergency_number || '',
        emergency_contact_name: user.emergency_contact_name || '',
        occupation: user.occupation || '',
        occupation_details: user.occupation_details || '',
        address: user.address || '',
        vihar_scope: user.vihar_scope || '',
        seva_preferences: (user.seva_preferences || []) as SevaPreference[],
    });

    useEffect(() => {
        setEditForm({
            date_of_birth: user.date_of_birth || '',
            anniversary_date: user.anniversary_date || '',
            blood_group: user.blood_group || '',
            emergency_number: user.emergency_number || '',
            emergency_contact_name: user.emergency_contact_name || '',
            occupation: user.occupation || '',
            occupation_details: user.occupation_details || '',
            address: user.address || '',
            vihar_scope: user.vihar_scope || '',
            seva_preferences: (user.seva_preferences || []) as SevaPreference[],
        });
    }, [user]);

    // Captain (ORG_ADMIN) fields — this profile represents the org's leadership,
    // not a personal sevak, so it edits captain/vice-captain names instead of
    // date of birth/blood group/etc.
    const [captainName, setCaptainName] = useState(user.full_name);
    const [viceCaptainName, setViceCaptainName] = useState(orgDetails?.vice_captain_name || '');
    const [viceCaptainMobile, setViceCaptainMobile] = useState(orgDetails?.vice_captain_mobile || '');
    const [captainMobile, setCaptainMobile] = useState(user.mobile || '');
    const [groupName, setGroupName] = useState(orgDetails?.name || '');
    const [groupCity, setGroupCity] = useState(orgDetails?.city || '');
    const [groupTown, setGroupTown] = useState(orgDetails?.town || '');
    const [groupPincode, setGroupPincode] = useState(orgDetails?.pincode || '');
    const [editingOrg, setEditingOrg] = useState(false);

    // Back to what is stored (on load, after saving, or on Cancel)
    const resetOrgFields = () => {
        setCaptainName(user.full_name);
        setViceCaptainName(orgDetails?.vice_captain_name || '');
        setViceCaptainMobile(orgDetails?.vice_captain_mobile || '');
        setCaptainMobile(user.mobile || '');
        setGroupName(orgDetails?.name || '');
        setGroupCity(orgDetails?.city || '');
        setGroupTown(orgDetails?.town || '');
        setGroupPincode(orgDetails?.pincode || '');
    };
    useEffect(resetOrgFields, [user.full_name, user.mobile, orgDetails?.name, orgDetails?.city, orgDetails?.town, orgDetails?.pincode, orgDetails?.vice_captain_name, orgDetails?.vice_captain_mobile]);

    const handleSave = async () => {
        if (editForm.emergency_number && editForm.emergency_number.replace(/\D/g, '').length !== 10) {
            showToast('Family emergency number must be 10 digits', 'error');
            return;
        }
        if (editForm.emergency_number && !editForm.emergency_contact_name.trim()) {
            showToast('Please enter whose number the family emergency number is', 'error');
            return;
        }
        if (editForm.occupation === 'Other' && !editForm.occupation_details.trim()) {
            showToast('Please specify your occupation', 'error');
            return;
        }
        if (editForm.date_of_birth && !isValidDob(editForm.date_of_birth)) {
            showToast('Please pick a valid date of birth', 'error');
            return;
        }
        if (editForm.anniversary_date && !isValidDob(editForm.anniversary_date)) {
            showToast('Please pick a valid anniversary date', 'error');
            return;
        }
        setIsSaving(true);
        try {
            await dataService.updateOwnProfile({
                // only sent when changed; picking a complete date sets it, clearing it removes it
                ...(editForm.date_of_birth !== (user.date_of_birth || '') ? { dateOfBirth: editForm.date_of_birth || null } : {}),
                ...(editForm.anniversary_date !== (user.anniversary_date || '') ? { anniversaryDate: editForm.anniversary_date || null } : {}),
                bloodGroup: editForm.blood_group,
                emergencyNumber: editForm.emergency_number,
                // the name belongs to the number: clearing the number clears the name too
                emergencyContactName: editForm.emergency_number ? editForm.emergency_contact_name.trim() : '',
                address: editForm.address,
                occupation: editForm.occupation,
                occupationDetails: editForm.occupation ? editForm.occupation_details.trim() : '',
                ...(BRAND.sevakViharPreferences ? { viharScope: editForm.vihar_scope, sevaPreferences: editForm.seva_preferences } : {}),
            });
            showToast('Profile updated successfully!', 'success');
            if (onProfileUpdated) await onProfileUpdated();
        } catch (err: any) {
            showToast(err.message || 'Failed to update profile', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    // Save stays grey until something actually differs from what is stored.
    const hasChanges = user.role === UserRole.SEVAK
        ? (editForm.date_of_birth !== (user.date_of_birth || '')
            || editForm.anniversary_date !== (user.anniversary_date || '')
            || editForm.blood_group !== (user.blood_group || '')
            || editForm.emergency_number !== (user.emergency_number || '')
            || editForm.emergency_contact_name.trim() !== (user.emergency_contact_name || '')
            || editForm.occupation !== (user.occupation || '')
            || editForm.occupation_details.trim() !== (user.occupation_details || '')
            || editForm.address.trim() !== (user.address || '').trim()
            || (BRAND.sevakViharPreferences && (editForm.vihar_scope !== (user.vihar_scope || '')
                || [...editForm.seva_preferences].sort().join('|') !== [...(user.seva_preferences || [])].sort().join('|'))))
        : (captainName.trim() !== user.full_name.trim()
            || viceCaptainName.trim() !== (orgDetails?.vice_captain_name || '').trim()
            || viceCaptainMobile !== (orgDetails?.vice_captain_mobile || '')
            || captainMobile !== (user.mobile || '')
            || groupName.trim() !== (orgDetails?.name || '').trim()
            || groupCity.trim() !== (orgDetails?.city || '').trim()
            || groupTown.trim() !== (orgDetails?.town || '').trim()
            || groupPincode !== (orgDetails?.pincode || ''));

    const handleSaveOrgDetails = async () => {
        if (!captainName.trim()) {
            showToast('Captain name is required', 'error');
            return;
        }
        if (captainMobile.length !== 10) {
            showToast('Captain mobile number must be 10 digits', 'error');
            return;
        }
        if (viceCaptainMobile && viceCaptainMobile.length !== 10) {
            showToast('Vice Captain mobile number must be 10 digits', 'error');
            return;
        }
        if (!groupName.trim()) {
            showToast('Group name is required', 'error');
            return;
        }
        if (groupPincode && !/^[1-9][0-9]{5}$/.test(groupPincode)) {
            showToast('Pin code must be 6 digits', 'error');
            return;
        }
        setIsSaving(true);
        try {
            // only what changed is sent
            await dataService.updateOrgLeadership({
                captainName: captainName.trim(),
                viceCaptainName: viceCaptainName.trim(),
                ...(viceCaptainMobile !== (orgDetails?.vice_captain_mobile || '') ? { viceCaptainMobile } : {}),
                ...(captainMobile !== (user.mobile || '') ? { captainMobile } : {}),
                ...(groupName.trim() !== (orgDetails?.name || '').trim() ? { groupName: groupName.trim() } : {}),
                ...(groupCity.trim() !== (orgDetails?.city || '').trim() ? { city: groupCity.trim() } : {}),
                ...(groupTown.trim() !== (orgDetails?.town || '').trim() ? { town: groupTown.trim() } : {}),
                ...(groupPincode !== (orgDetails?.pincode || '') ? { pincode: groupPincode } : {}),
            });
            showToast('Organization details updated!', 'success');
            setEditingOrg(false);
            if (onProfileUpdated) await onProfileUpdated();
        } catch (err: any) {
            showToast(err.message || 'Failed to update organization details. Has scripts/add_vice_captain_name.sql been run?', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    // Push notification permission. Native (Android/Capacitor) and web are
    // genuinely different permission models — this used to check only the
    // browser's window.Notification API, which doesn't exist in the Capacitor
    // WebView, so every native install permanently saw "this browser doesn't
    // support push notifications" even though OneSignal's native plugin (see
    // services/oneSignalService.ts) was working correctly the whole time.
    const isNativePlatform = (): boolean => {
        const capacitor = (globalThis as any).Capacitor;
        return !!capacitor && typeof capacitor.isNativePlatform === 'function' && capacitor.isNativePlatform();
    };

    const [pushPermission, setPushPermission] = useState<'checking' | 'granted' | 'denied' | 'default' | 'unsupported'>('checking');
    const [pushBusy, setPushBusy] = useState(false);
    // Opted in = OneSignal sends to this device. Switched off in the app it stays false even while the phone still
    // allows notifications, so the switch below shows what the person actually gets.
    const [pushOptedIn, setPushOptedIn] = useState<boolean | null>(null);

    // The web OneSignal SDK may never finish loading (blocked, other domain): answer within 3 s regardless.
    const withWebOneSignal = <T,>(fn: (OneSignal: any) => Promise<T> | T, fallback: T): Promise<T> =>
        new Promise<T>((resolve) => {
            const timer = window.setTimeout(() => resolve(fallback), 3000);
            // @ts-ignore
            window.OneSignalDeferred = window.OneSignalDeferred || [];
            // @ts-ignore
            window.OneSignalDeferred.push(async (OneSignal: any) => {
                try { resolve(await fn(OneSignal)); } catch { resolve(fallback); } finally { window.clearTimeout(timer); }
            });
        });

    const readPushOptedIn = async () => {
        if (!PUSH_ENABLED) return;
        try {
            if (isNativePlatform()) {
                const OneSignal = await getNativeOneSignal();
                if (!OneSignal) throw new Error('Push notifications are not available on this device');
                setPushOptedIn(await OneSignal.User.pushSubscription.getOptedInAsync());
            } else {
                setPushOptedIn(await withWebOneSignal(OS => !!OS.User?.PushSubscription?.optedIn, null as boolean | null));
            }
        } catch {
            setPushOptedIn(null);
        }
    };

    const readPushPermission = async () => {
        void readPushOptedIn();
        if (isNativePlatform()) {
            try {
                const OneSignal = await getNativeOneSignal();
                if (!OneSignal) throw new Error('Push notifications are not available on this device');
                const hasPermission = await OneSignal.Notifications.hasPermission();
                if (hasPermission) {
                    setPushPermission('granted');
                    return;
                }
                // Android only re-prompts if it hasn't asked yet (or the user
                // hasn't permanently denied it) — that's the closest native
                // equivalent to the browser's 'default' vs 'denied' split.
                const canAskAgain = await OneSignal.Notifications.canRequestPermission();
                setPushPermission(canAskAgain ? 'default' : 'denied');
            } catch (e) {
                console.error('Failed to read native push permission', e);
                setPushPermission('unsupported');
            }
            return;
        }
        if (typeof Notification === 'undefined') {
            setPushPermission('unsupported');
            return;
        }
        setPushPermission(Notification.permission as 'granted' | 'denied' | 'default');
    };

    useEffect(() => {
        readPushPermission();
        if (isNativePlatform()) {
            // Re-check when the app resumes, in case the user changed the
            // permission from Android's own system Settings and came back.
            let listenerHandle: { remove: () => void } | undefined;
            let cancelled = false;
            import('@capacitor/app').then(({ App: CapacitorApp }) => {
                if (cancelled) return;
                CapacitorApp.addListener('resume', () => readPushPermission()).then(h => { listenerHandle = h; });
            });
            return () => { cancelled = true; listenerHandle?.remove(); };
        }
        // Re-check on focus in case the user changed the site permission from
        // outside the app (e.g. Chrome's own site settings) and came back.
        const onFocus = () => readPushPermission();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, []);

    const handleDisablePush = async () => {
        if (pushBusy) return;
        setPushBusy(true);
        try {
            if (isNativePlatform()) {
                const OneSignal = await getNativeOneSignal();
                if (!OneSignal) throw new Error('Push notifications are not available on this device');
                await OneSignal.User.pushSubscription.optOut();
            } else {
                await withWebOneSignal(OS => OS.User?.PushSubscription?.optOut?.(), undefined);
            }
            setPushOptedIn(false);
            showToast('Notifications turned off on this device', 'info');
        } catch (e) {
            console.error('Failed to turn off notifications', e);
            showToast('Could not turn notifications off. Please try again.', 'error');
        } finally {
            setPushBusy(false);
        }
    };

    const handleEnablePush = async () => {
        if (pushBusy) return;
        setPushBusy(true);
        try {
            if (isNativePlatform()) {
                const OneSignal = await getNativeOneSignal();
                if (!OneSignal) throw new Error('Push notifications are not available on this device');
                const { NotificationPermission } = await import('../services/notificationPermission');
                // asked by the app itself (not OneSignal's permission screen, see notificationPermission.ts); if
                // Android won't ask again (declined before), open the app's notification settings instead
                const { granted } = await NotificationPermission.request();
                if (!granted) await NotificationPermission.openSettings();
                if (granted) {
                    // permission is already granted here, so this doesn't show OneSignal's own permission screen
                    await OneSignal.User.pushSubscription.optIn();
                    if (user.username) await OneSignal.login(user.username);
                }
                await readPushPermission();
                if (granted) {
                    showToast('Notifications enabled on this device!', 'success');
                } else {
                    showToast('Notification permission was not granted.', 'info');
                }
                return;
            }

            // @ts-ignore
            window.OneSignalDeferred = window.OneSignalDeferred || [];
            await new Promise<void>((resolve) => {
                // @ts-ignore
                window.OneSignalDeferred.push(async function (OneSignal: any) {
                    try {
                        await OneSignal.Slidedown.prompt();
                        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                            await OneSignal.User?.PushSubscription?.optIn?.();
                        }
                        if (user.username) {
                            await OneSignal.login(user.username);
                        }
                    } catch (e) {
                        console.error('OneSignal prompt failed', e);
                    } finally {
                        resolve();
                    }
                });
            });

            // Give the browser a moment to settle the permission change before re-reading it.
            await new Promise(r => setTimeout(r, 400));
            await readPushPermission();

            if (Notification.permission === 'granted') {
                showToast('Notifications enabled on this device!', 'success');
            } else if (Notification.permission === 'denied') {
                showToast(`Notifications are blocked for ${BRAND.name} in your browser settings.`, 'error');
            } else {
                showToast('Notification setup was not completed.', 'info');
            }
        } catch (e) {
            console.error('Failed to enable notifications', e);
            showToast('Could not enable notifications. Please try again.', 'error');
        } finally {
            setPushBusy(false);
        }
    };

    const isSevak = user.role === UserRole.SEVAK;

    const accountBadge = getAccountBadge(user.username);

    // Sevak profile completeness (shown as a ring around the photo): services/profileCompletion.
    const missingFields = getMissingProfileFields(user);
    const completionPct = getProfileCompletion(user);
    const ringColor = completionPct === 100 ? '#16A34A' : completionPct >= 50 ? '#F59E0B' : '#DC2626';
    const RING = 104, RING_R = 48, RING_C = 2 * Math.PI * RING_R;
    const joinedLabel = user.created_at && !isNaN(new Date(user.created_at).getTime())
        ? new Date(user.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
        : null;

    return (
        <div className="max-w-xl mx-auto space-y-5 pb-10">
            {/* Top bar */}
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <h1 className="display text-[1.7rem] sm:text-[2.3rem] font-extrabold text-ink truncate">Profile & Settings</h1>
                </div>
                {onOpenSos && <SosButton currentUser={user} onOpenDetail={onOpenSos} />}
            </div>

            {/* Avatar card */}
            <div className="bg-surface rounded-[22px] py-5 px-5 flex items-center gap-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
                <div className="relative shrink-0" style={{ width: RING, height: RING }} title={isSevak ? (missingFields.length ? `Profile ${completionPct}% complete. Still to add: ${missingFields.join(', ')}` : 'Profile 100% complete') : undefined}>
                    {isSevak && (
                        <svg className="absolute inset-0" width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} style={{ transform: 'rotate(-90deg)' }} aria-hidden="true">
                            <circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" stroke="#EFE7DE" strokeWidth="5" />
                            <circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" stroke={ringColor} strokeWidth="5" strokeLinecap="round"
                                strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - completionPct / 100)} style={{ transition: 'stroke-dashoffset 600ms ease-out' }} />
                        </svg>
                    )}
                    <div className="absolute rounded-full overflow-hidden" style={{ inset: 8 }}>
                        <Avatar name={user.full_name} url={avatarUrl} size={88} variant="gradient" className="text-[28px]" />
                        {uploadingAvatar && (
                            <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center">
                                <Loader2 size={22} className="animate-spin text-white" />
                            </div>
                        )}
                    </div>
                    {isSevak && (
                        <span className="absolute left-1/2 -translate-x-1/2 -bottom-1 rounded-full border-2 border-white px-2 py-0.5 text-[11px] font-extrabold leading-none text-white whitespace-nowrap" style={{ background: ringColor }}>
                            {completionPct}%
                        </span>
                    )}
                    <button
                        onClick={() => avatarInputRef.current?.click()}
                        disabled={uploadingAvatar}
                        title="Change photo"
                        className="absolute top-0 right-0 w-7 h-7 rounded-full bg-[#241C17] border-2 border-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform disabled:opacity-60"
                    >
                        <Camera size={13} className="text-white" />
                    </button>
                    <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleAvatarFileChange}
                    />
                </div>
                <div className="min-w-0 flex-1">
                    <p className="m-0 flex items-center gap-1.5 text-lg font-extrabold text-ink">
                        <span className="truncate">{user.full_name}</span>
                        {accountBadge && <BadgeCheck size={20} className="shrink-0 fill-[#1D9BF0] text-white" aria-label="Verified" />}
                    </p>
                    <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-ink-2 uppercase tracking-wide">
                        <span>{user.role === UserRole.ORG_ADMIN ? 'Captain' : 'Sevak'}</span>
                        {accountBadge && (
                            <span className="rounded-full bg-[#E8F4FD] px-2 py-0.5 text-[11px] font-extrabold normal-case tracking-normal text-[#1D7FC4]">{accountBadge.title}</span>
                        )}
                    </p>
                    {joinedLabel && (
                        <p className="m-0 mt-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-2">
                            <CalendarDays size={13} className="shrink-0" /> Joined {joinedLabel}
                        </p>
                    )}
                </div>
            </div>

            {/* Sankalp: a Sevak's own target / the Captain's Group Sankalp + "Sevaks can edit" switch */}
            <SankalpSettingsCard user={user} />

            {/* Captain: the group's "No Vihar Since N Days" reminders (on/off, days, message) */}
            {user.role === UserRole.ORG_ADMIN && <ReminderSettingsCard user={user} />}

            {/* Sevak: WhatsApp reminder opt-in (only appears once the super-admin switches WhatsApp on for this group) */}
            {isSevak && <WhatsAppOptInCard />}

            {/* Profile Incomplete nudge */}
            {isSevak && missingFields.some(f => f !== 'Date of birth') && (
                <div className="px-4 py-3 bg-info-soft border border-info-soft rounded-2xl flex items-start gap-3">
                    <div className="mt-0.5 text-info shrink-0">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                    </div>
                    <div>
                        <p className="text-sm font-bold text-blue-900 mb-0.5">Please Complete Your Profile</p>
                        <p className="text-xs text-info leading-relaxed">Filling in your Blood Group, Family Emergency Number (and whose it is), Occupation, Address{BRAND.sevakViharPreferences ? ', Vihar Type and Seva Preference' : ''} ensures we can assist you promptly during an incident, and is required for your Vihar Sevak Card.</p>
                    </div>
                </div>
            )}

            {/* Your Details */}
            <div className="bg-surface rounded-[22px] p-5 sm:p-6 flex flex-col gap-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
                <div className="flex items-center justify-between gap-3">
                    <p className="m-0 text-sm font-bold text-ink">{isSevak ? 'Your Details' : 'Organization Details'}</p>
                    {!isSevak && !editingOrg && (
                        <button type="button" onClick={() => setEditingOrg(true)} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100 text-[13px] font-semibold hover:bg-brand-100">
                            <Pencil size={14} /> Edit
                        </button>
                    )}
                </div>

                {isSevak ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Username — read-only */}
                        <div>
                            <label className={fieldLabelClass}>Username</label>
                            <p className="m-0 py-2.5 px-3.5 rounded-xl bg-sunken/60 font-semibold text-ink text-sm truncate">{user.username}</p>
                        </div>

                        {/* Mobile Number — read-only */}
                        <div>
                            <label className={fieldLabelClass}>Mobile Number</label>
                            <p className="m-0 py-2.5 px-3.5 rounded-xl bg-sunken/60 font-semibold text-ink text-sm">{user.mobile}</p>
                        </div>

                        {/* Blood Group */}
                        <div>
                            <label className={fieldLabelClass}>Blood Group</label>
                            <ThemedSelect value={editForm.blood_group} onChange={v => setEditForm({ ...editForm, blood_group: v })} options={[...BLOOD_GROUPS]} placeholder="— Select —" title="Blood Group" className={fieldInputClass} />
                        </div>

                        {/* Date of Birth: age is worked out from it */}
                        <div>
                            <label className={fieldLabelClass}>Date of Birth</label>
                            <DateOfBirthField value={editForm.date_of_birth} onChange={v => setEditForm({ ...editForm, date_of_birth: v })} className={fieldInputClass} />
                        </div>

                        {/* Wedding anniversary (optional) */}
                        <div>
                            <label className={fieldLabelClass}>Anniversary</label>
                            <DateOfBirthField kind="anniversary" value={editForm.anniversary_date} onChange={v => setEditForm({ ...editForm, anniversary_date: v })} className={fieldInputClass} />
                        </div>

                        {/* Family Emergency Number + whose number it is */}
                        <div>
                            <label className={fieldLabelClass}>Family Emergency Contact Name</label>
                            <input
                                type="text"
                                maxLength={80}
                                value={editForm.emergency_contact_name}
                                onChange={e => setEditForm({ ...editForm, emergency_contact_name: e.target.value })}
                                placeholder="Whose number? e.g. Father, Spouse, Brother"
                                className={fieldInputClass}
                            />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Family Emergency Number</label>
                            <input
                                type="tel"
                                maxLength={10}
                                value={editForm.emergency_number}
                                onChange={e => setEditForm({ ...editForm, emergency_number: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                placeholder="10-digit family number"
                                className={fieldInputClass}
                            />
                        </div>

                        {/* Occupation / Profession (recommended) */}
                        <div>
                            <label className={fieldLabelClass}>Occupation / Profession <span className="ml-1 rounded-full bg-brand-50 px-1.5 py-0.5 text-[11px] font-extrabold normal-case tracking-normal text-brand-700">Recommended</span></label>
                            <ThemedSelect value={editForm.occupation} onChange={v => setEditForm({ ...editForm, occupation: v, occupation_details: v ? editForm.occupation_details : '' })} options={[...OCCUPATIONS]} placeholder="Select occupation" title="Occupation" className={fieldInputClass} />
                        </div>
                        {editForm.occupation && (
                            <div>
                                <label className={fieldLabelClass}>{editForm.occupation === 'Other' ? 'Specify Occupation' : 'Occupation Details (optional)'}</label>
                                <input
                                    type="text"
                                    maxLength={120}
                                    value={editForm.occupation_details}
                                    onChange={e => setEditForm({ ...editForm, occupation_details: e.target.value })}
                                    placeholder={editForm.occupation === 'Other' ? 'Enter occupation' : 'e.g. Textile trader, Software engineer'}
                                    className={fieldInputClass}
                                />
                            </div>
                        )}

                        {/* Address */}
                        <div className="sm:col-span-2">
                            <label className={fieldLabelClass}>Address</label>
                            <textarea
                                value={editForm.address}
                                onChange={e => setEditForm({ ...editForm, address: e.target.value })}
                                placeholder="Your full address"
                                rows={2}
                                className={fieldInputClass + ' resize-none'}
                            />
                        </div>

                        {/* Vihar preferences (Shraman Seva Group) */}
                        {BRAND.sevakViharPreferences && (
                            <div className="sm:col-span-2 rounded-2xl bg-surface p-4 flex flex-col gap-3">
                                <div>
                                    <p className="m-0 text-sm font-bold text-ink">Vihar Preferences</p>
                                    <p className="m-0 text-xs text-ink-2">Which Vihars you join and how you like to serve.</p>
                                </div>
                                <ViharPreferencesFields
                                    scope={editForm.vihar_scope}
                                    preferences={editForm.seva_preferences}
                                    onChange={({ scope, preferences }) => setEditForm({ ...editForm, vihar_scope: scope, seva_preferences: preferences })}
                                    selectClassName={fieldInputClass}
                                    labelClassName={fieldLabelClass}
                                />
                            </div>
                        )}

                        {/* Gender — read-only */}
                        <div>
                            <label className={fieldLabelClass}>Gender</label>
                            <p className={`m-0 py-2.5 px-3.5 rounded-xl bg-sunken/60 font-semibold text-sm ${user.gender === 'Female' ? 'text-pink-600' : 'text-info'}`}>
                                {user.gender || 'Not specified'}
                            </p>
                        </div>

                        {/* Organization — read-only */}
                        <div>
                            <label className={fieldLabelClass}>Vihar Seva Group</label>
                            <p className="m-0 py-2.5 px-3.5 rounded-xl bg-sunken/60 font-semibold text-ink text-sm truncate">{orgName || '—'}</p>
                        </div>

                        {/* Captain — read-only */}
                        <div>
                            <label className={fieldLabelClass}>Captain</label>
                            <p className="m-0 py-2.5 px-3.5 rounded-xl bg-sunken/60 font-semibold text-ink text-sm truncate">{myCaptain || '—'}</p>
                        </div>
                        {orgDetails?.vice_captain_name && (
                            <div>
                                <label className={fieldLabelClass}>Vice Captain</label>
                                <p className="m-0 py-2.5 px-3.5 rounded-xl bg-sunken/60 font-semibold text-ink text-sm truncate">{orgDetails.vice_captain_name}</p>
                            </div>
                        )}
                    </div>
                ) : !editingOrg ? (
                    // Read view: label and value, like the rest of the app (Edit opens the fields)
                    <dl className="m-0 divide-y divide-line rounded-2xl bg-sunken/40 ring-1 ring-inset ring-line">
                        {[
                            { label: 'Username', value: user.username, note: 'Your sign-in email' },
                            { label: 'Captain Name', value: user.full_name },
                            { label: 'Captain Mobile Number', value: user.mobile },
                            { label: 'Vice Captain Name', value: orgDetails?.vice_captain_name },
                            { label: 'Vice Captain Mobile Number', value: orgDetails?.vice_captain_mobile },
                            { label: 'Group Name', value: orgName },
                            { label: 'Town, City, Pin code', value: [[orgDetails?.town, orgDetails?.city].filter(Boolean).join(', '), orgDetails?.pincode].filter(Boolean).join(' ') },
                            { label: 'Vihar Year Duration', value: `${currentVY.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} – ${currentVY.end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} (${currentVY.label})` },
                        ].map(row => (
                            <div key={row.label} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-4 px-4 py-3">
                                <dt className="text-[13px] text-ink-3">{row.label}</dt>
                                <dd className={`m-0 text-[15px] font-semibold sm:text-right [overflow-wrap:anywhere] ${row.value ? 'text-ink' : 'text-ink-3 font-normal'}`}>
                                    {row.value || 'Not added'}
                                    {row.note && <span className="block text-[12px] font-normal text-ink-3">{row.note}</span>}
                                </dd>
                            </div>
                        ))}
                    </dl>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Username: the Captain's sign-in email, not changed here */}
                        <div className="sm:col-span-2">
                            <label className={fieldLabelClass}>Username</label>
                            <p className="m-0 py-2.5 px-3.5 rounded-xl bg-sunken/60 font-semibold text-ink-2 text-sm truncate">{user.username}</p>
                            <p className="mt-1 text-[12px] text-ink-3">Your sign-in email. To change it, contact {BRAND.name} support.</p>
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Captain Name</label>
                            <input type="text" maxLength={120} value={captainName} onChange={e => setCaptainName(e.target.value)} placeholder="Captain's full name" className={fieldInputClass} />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Captain Mobile Number</label>
                            <input type="tel" inputMode="numeric" maxLength={10} value={captainMobile} onChange={e => setCaptainMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="10 digits" className={fieldInputClass} />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Vice Captain Name</label>
                            <input type="text" maxLength={120} value={viceCaptainName} onChange={e => setViceCaptainName(e.target.value)} placeholder="Optional" className={fieldInputClass} />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Vice Captain Mobile Number</label>
                            <input type="tel" inputMode="numeric" maxLength={10} value={viceCaptainMobile} onChange={e => setViceCaptainMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="Optional, 10 digits" className={fieldInputClass} />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Group Name</label>
                            <input type="text" maxLength={120} value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="e.g. Vihar Seva Group" className={fieldInputClass} />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Town / Area</label>
                            <input type="text" maxLength={80} value={groupTown} onChange={e => setGroupTown(e.target.value)} placeholder="e.g. Vashi" className={fieldInputClass} />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>City</label>
                            <input type="text" maxLength={80} value={groupCity} onChange={e => setGroupCity(e.target.value)} placeholder="e.g. Navi Mumbai" className={fieldInputClass} />
                        </div>
                        <div>
                            <label className={fieldLabelClass}>Pin code</label>
                            <input type="text" inputMode="numeric" maxLength={6} value={groupPincode} onChange={e => setGroupPincode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 digits, shown on Sevak ID cards" className={fieldInputClass} />
                        </div>
                        <div className="sm:col-span-2 flex gap-3 pt-1">
                            <button type="button" onClick={() => { resetOrgFields(); setEditingOrg(false); }} disabled={isSaving} className="flex-1 h-12 rounded-full text-[15px] font-semibold bg-surface ring-1 ring-inset ring-line text-ink disabled:opacity-50">
                                Cancel
                            </button>
                            <button type="button" onClick={handleSaveOrgDetails} disabled={isSaving || !hasChanges} className="flex flex-1 items-center justify-center gap-2 h-12 rounded-full text-[15px] font-semibold bg-brand text-ink hover:bg-brand-600 disabled:opacity-50">
                                {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                                {isSaving ? 'Saving…' : 'Save'}
                            </button>
                        </div>
                    </div>
                )}

                {isSevak && (
                <button
                    onClick={handleSave}
                    disabled={isSaving || !hasChanges}
                    className={`w-full py-3.5 font-extrabold rounded-2xl transition-all flex items-center justify-center gap-2 mt-1 ${hasChanges ? 'bg-brand hover:bg-brand-600 text-white shadow-sm active:scale-[0.98]' : 'bg-line text-ink-3 cursor-not-allowed'} ${isSaving ? 'opacity-60' : ''}`}
                >
                    {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                    {isSaving ? 'Saving…' : 'Save Changes'}
                </button>
                )}
            </div>

            {/* Vihar Seva ID Card (Sevaks only; a Captain account has no card) */}
            {user.role !== UserRole.ORG_ADMIN && (
            <div className="bg-surface rounded-[22px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
                <div className="flex items-center gap-3">
                    <div className="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#FFF0E5' }}>
                        <CreditCard size={18} style={{ color: '#DE6B38' }} />
                    </div>
                    <div>
                        <p className="font-bold text-ink text-sm">Vihar Seva ID Card</p>
                        <p className="text-xs text-ink-2 mt-0.5">Your ID card with QR code: pick a theme, save, share or print</p>
                    </div>
                </div>
                <button
                    onClick={() => setShowIdCard(true)}
                    className="px-4 py-2 bg-sunken/60 text-sm font-bold text-ink rounded-xl hover:bg-sunken active:scale-95 transition-transform flex items-center justify-center gap-2 shrink-0"
                >
                    <Printer size={16} /> View Card
                </button>
            </div>
            )}

            {/* About the app */}
            {onOpenAbout && (
                <button type="button" onClick={onOpenAbout} className="w-full flex items-center gap-3 p-4 rounded-[22px] bg-surface ring-1 ring-inset ring-line hover:bg-white transition-colors text-left">
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white ring-1 ring-inset ring-line overflow-hidden">
                        <img src={BRAND.logo} alt="" className={`h-9 w-9 object-contain ${BRAND.logoPadded ? 'scale-[1.4]' : ''}`} />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold text-ink">About {BRAND.name}</span>
                        <span className="block text-[12.5px] text-ink-3">Version, help, privacy and links</span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-ink-3" />
                </button>
            )}

            {/* App Settings */}
            <div className="bg-surface rounded-[22px] p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
                <p className="m-0 mb-4 text-sm font-bold text-ink">App Settings</p>

                {pushPermission === 'denied' && !isNativePlatform() ? (
                    // Web only — once a browser blocks a site's notification permission,
                    // no in-app button can undo that, unlike native (see below).
                    <div className="p-4 bg-err-soft border border-err-soft rounded-2xl flex items-start gap-3">
                        <AlertTriangle size={18} className="text-err mt-0.5 shrink-0" />
                        <div>
                            <p className="font-medium text-red-900 text-sm">Notifications are blocked in your browser</p>
                            <p className="text-xs text-err mt-1 leading-relaxed">
                                Your browser is blocking notifications for {BRAND.name}, so nothing inside the app can turn them back on.
                                In Chrome: tap the <strong>lock / info icon</strong> next to the address bar → <strong>Permissions</strong> (or Site settings) →
                                set <strong>Notifications</strong> to <strong>Allow</strong> → then reload the app.
                            </p>
                        </div>
                    </div>
                ) : !PUSH_ENABLED ? (
                    // This build has no push service of its own yet (e.g. a new white-label brand), so there is
                    // nothing to enable; in-app notifications (the bell) still work.
                    <div className="flex items-center gap-3 p-4 rounded-2xl" style={{ background: '#F7F4F0' }}>
                        <div className="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: '#FFF0E5' }}>
                            <BellOff size={18} style={{ color: '#B5602C' }} />
                        </div>
                        <div className="min-w-0">
                            <p className="font-bold text-ink text-sm">Push Notifications</p>
                            <p className="text-xs mt-0.5 text-ink-2">Coming soon for {BRAND.name}. Until then, alerts appear under the bell icon in the app.</p>
                        </div>
                    </div>
                ) : pushPermission === 'unsupported' ? (
                    <div className="p-4 rounded-2xl text-xs text-ink-2" style={{ background: '#F7F4F0' }}>
                        Push notifications aren't available on this device.
                    </div>
                ) : (() => {
                    // On = the phone allows notifications AND this device is opted in. Unknown opt-in (SDK not ready)
                    // follows the permission, which is what it used to show.
                    const pushOn = pushPermission === 'granted' && pushOptedIn !== false;
                    const blockedOnPhone = pushPermission === 'denied';
                    return (
                        <div className="flex items-center justify-between p-4 rounded-2xl gap-3 bg-sunken/60">
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center bg-brand-50">
                                    {pushOn ? <Bell size={18} className="text-brand-700" /> : <BellOff size={18} className="text-ink-3" />}
                                </div>
                                <div className="min-w-0">
                                    <p className="font-bold text-ink text-sm">Push Notifications</p>
                                    {pushOn ? (
                                        <p className="text-xs mt-0.5 text-ok font-medium">On for this device</p>
                                    ) : blockedOnPhone ? (
                                        <p className="text-xs mt-0.5 text-ink-2">Off. Turn on to allow them in your phone settings</p>
                                    ) : (
                                        <p className="text-xs mt-0.5 text-ink-2">Off. Turn on for Vihar alerts and updates</p>
                                    )}
                                </div>
                            </div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={pushOn}
                                aria-label="Push notifications on this device"
                                onClick={pushOn ? handleDisablePush : handleEnablePush}
                                disabled={pushBusy || pushPermission === 'checking'}
                                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${pushOn ? 'bg-green-500' : 'bg-gray-300'}`}
                            >
                                <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-surface shadow transition-all flex items-center justify-center ${pushOn ? 'left-[1.4rem]' : 'left-0.5'}`}>
                                    {pushBusy && <Loader2 size={12} className="animate-spin text-ink-3" />}
                                </span>
                            </button>
                        </div>
                    );
                })()}
            </div>

            {/* Safety: a way to report a child-safety / safety concern. Hidden in the app for now; the
                /child-safety page itself stays public (Google Play's child-safety standards link points there). */}
            <a
                href="/child-safety"
                className="hidden items-center justify-between gap-3 rounded-[22px] bg-surface p-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)]"
            >
                <span>
                    <span className="block text-sm font-bold text-ink">Report a safety concern</span>
                    <span className="block text-xs text-ink-2">Child safety standards and how to reach us</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-ink-2" />
            </a>

            {/* Captains choose their own password (Sevaks' passwords are managed by their Captain) */}
            {user.role === UserRole.ORG_ADMIN && <ChangePasswordCard />}

            {/* Sign Out */}
            {onLogout && (
                <button
                    onClick={onLogout}
                    className="w-full flex items-center justify-center gap-2 py-3.5 bg-surface rounded-2xl shadow-sm border border-line text-err font-bold text-sm hover:bg-err-soft active:scale-[0.98] transition-all"
                >
                    <LogOut size={16} />
                    Sign Out
                </button>
            )}

            {/* which web build is running (the Android app updates itself; this shows that it did) */}
            <p className="text-center text-[11px] text-ink-3">{BRAND.shortName} · build {__APP_BUILD__}</p>

            {/* Avatar Crop Modal */}
            {cropFile && (
                <AvatarCropModal
                    file={cropFile}
                    onCancel={() => setCropFile(null)}
                    onConfirm={handleCropConfirm}
                />
            )}

            {/* ID Card Modal */}
            {showIdCard && (
                <div className="fixed inset-0 z-[100] bg-surface flex flex-col pt-16 items-center p-4 print:pt-0 pb-16 overflow-y-auto">
                    <div className="w-full max-w-md print:hidden flex items-center justify-between mb-8 pr-4">
                        <button onClick={() => setShowIdCard(false)} className="flex items-center gap-2 text-ink-2 hover:text-ink font-medium">
                            <ArrowLeft size={20} /> Back to Profile
                        </button>
                    </div>
                    <div className="flex flex-col items-center justify-center min-h-[50vh]">
                        <IDCardBadge user={user} orgName={orgName} orgCity={orgDetails?.city || fallbackOrg?.city || null} orgTown={orgDetails?.town || null} orgPincode={orgDetails?.pincode || null} />
                    </div>
                </div>
            )}
        </div>
    );
};

export default ProfileSection;
