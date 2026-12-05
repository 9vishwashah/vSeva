import React, { useState } from 'react';
import { supabase } from '../services/supabase';
import { Loader2, ArrowLeft } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { BRAND } from '@brand';
import { lookupPin } from '../services/pincode';

interface RegisterAdminProps {
    onBack: () => void;
    onSuccess: () => void;
}

const RegisterAdmin: React.FC<RegisterAdminProps> = ({ onBack, onSuccess }) => {
    const [formData, setFormData] = useState({
        captainName: '',
        viceCaptainName: '',
        viceCaptainMobile: '',
        mobile: '',
        email: '',
        address: '',
        city: '',
        town: '',
        pincode: '',
        district: '',
        // filled from the PIN code (never assumed)
        state: '',
        viharGroupName: 'Vihar Seva Group',
        sanghName: ''
    });
    const [pinLoading, setPinLoading] = useState(false);
    const [pinAreas, setPinAreas] = useState<string[]>([]);
    const [pinNote, setPinNote] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [isSuccess, setIsSuccess] = useState(false);
    const { showToast } = useToast();

    const handleChange = async (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));

        // PIN code: digits only, and a complete 6-digit PIN fills Town, City, District and State
        if (name === 'pincode') {
            const pin = value.replace(/\D/g, '').slice(0, 6);
            setFormData(prev => ({ ...prev, pincode: pin }));
            if (pin.length === 6) handlePinLookup(pin);
            else { setPinAreas([]); setPinNote(null); }
        }
    };

    const handlePinLookup = async (pin: string) => {
        setPinLoading(true);
        setPinNote(null);
        try {
            const details = await lookupPin(pin);
            if (!details) {
                setPinAreas([]);
                setPinNote('PIN code not found. Please check it, or fill the details below yourself.');
                return;
            }
            setFormData(prev => prev.pincode !== pin ? prev : ({
                ...prev,
                town: details.town,
                city: details.city,
                district: details.district,
                state: details.state,
            }));
            setPinAreas(details.areas);
            setPinNote(details.areas.length > 1 ? 'Filled from the PIN code. Pick your exact area if it is different.' : 'Filled from the PIN code. You can edit any field.');
        } catch (err) {
            console.warn("PIN lookup failed:", err);
            setPinNote('Could not look up the PIN code right now. Please fill the details yourself.');
        } finally {
            setPinLoading(false);
        }
    };

    // Brands that don't ask for a group name use "<Brand>, <Town>" (e.g. "Shraman Seva Group, Vashi").
    // The app shows an organisation as "<name>, <city>", so exports and headers read
    // "Shraman Seva Group, Vashi, Navi Mumbai".
    const resolveGroupName = () =>
        BRAND.registration.askGroupName
            ? (formData.viharGroupName.trim() === '' ? 'Vihar Seva Group' : formData.viharGroupName.trim())
            : [BRAND.name, formData.town.trim()].filter(Boolean).join(', ');

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);

        const finalViharGroupName = resolveGroupName();

        try {
            // Updated Flow: Submit Request to 'registration_requests' table
            const request = {
                    captain_name: formData.captainName,
                    vice_captain_name: formData.viceCaptainName,
                    vice_captain_mobile: formData.viceCaptainMobile,
                    mobile: formData.mobile,
                    email: formData.email,
                    full_address: formData.address,
                    city: formData.city,
                    town: formData.town,
                    pin_code: formData.pincode,
                    district: formData.district.trim() || null,
                    state: formData.state,
                    vihar_group_name: finalViharGroupName,
                    sangh_name: formData.sanghName,
                    password: formData.mobile, // Setting Mobile Number as Password per requirement
                    // Only branded deployments tag the request (vSeva rows keep brand NULL).
                    ...(BRAND.dbBrand ? { brand: BRAND.dbBrand } : {})
            };
            let { error } = await supabase.from('registration_requests').insert(request);
            // Until scripts/add_vice_captain_mobile.sql has run the column doesn't exist: submit without it
            // instead of turning the Captain away.
            if (error && /vice_captain_mobile/i.test(error.message || '')) {
                const { vice_captain_mobile: _skip, ...withoutMobile } = request;
                ({ error } = await supabase.from('registration_requests').insert(withoutMobile));
            }

            if (error) throw error;

            setIsSuccess(true);
            showToast("Request submitted successfully!", 'success');

        } catch (err: any) {
            console.error(err);
            showToast(err.message || "Request failed.", 'error');
        } finally {
            setLoading(false);
        }
    };

    if (isSuccess) {
        const uniqueId = `REQ-${Date.now().toString().slice(-4)}`;
        const finalViharGroupName = resolveGroupName();
        const waMessage =
`I have submitted a ${BRAND.name} Captain account request.

Captain: ${formData.captainName}
Mobile: ${formData.mobile}
Group: ${finalViharGroupName}
Area: ${formData.town}, ${formData.city}
District: ${formData.district}
State: ${formData.state}

Kindly review and Approve.`;
        const waLink = `https://wa.me/${BRAND.contact.whatsapp}?text=${encodeURIComponent(waMessage)}`;

        return (
            <div className="text-center space-y-5 animate-in fade-in zoom-in duration-300 py-4">
                <div className="w-20 h-20 bg-brand-50 text-brand rounded-full flex items-center justify-center mx-auto">
                    <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                </div>

                <div className="space-y-4">
                    <h2 className="display text-[2.2rem] font-extrabold text-ink">Request Submitted!</h2>
                    <p className="text-[15px] text-ink-2 max-w-sm mx-auto leading-relaxed">
                        Thank you for registering <strong>{finalViharGroupName}</strong>. <br />
                        We verify every organization manually to ensure authenticity.
                    </p>
                    <div className="bg-info-soft p-4 rounded-2xl max-w-sm mx-auto">
                        <p className="text-sm text-info font-medium">
                            Please allow 24-48 hours for review. Since this is a manual process, you can speed it up by chatting with us.
                        </p>
                    </div>
                </div>

                <div className="space-y-3 max-w-sm mx-auto pt-4">
                    <a
                        href={waLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-14 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-full font-semibold transition flex items-center justify-center gap-2 active:translate-y-px"
                    >
                        <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.008-.57-.008-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" /></svg>
                        Send request for approval
                    </a>

                    <button
                        onClick={onSuccess}
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-surface text-[15px] font-semibold text-ink ring-1 ring-inset ring-line transition hover:bg-white"
                    >
                        Back to Login
                    </button>
                </div>
            </div>
        );
    }

    const ex = BRAND.registrationExamples;
    const inputCls = 'h-12 w-full rounded-field bg-white text-[16px] text-ink placeholder:text-ink-3/70 ring-1 ring-inset ring-line outline-none transition focus:ring-2 focus:ring-ink px-4';
    const field = (label: React.ReactNode, input: React.ReactNode, wide = false) => (
        <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
            <span className="mb-1.5 block text-sm font-medium text-ink-2">{label}</span>
            {input}
        </label>
    );

    return (
        <div className="animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="mb-5 flex items-center gap-3">
                <button type="button" onClick={onBack} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sunken text-ink transition-colors hover:bg-line">
                    <ArrowLeft size={20} />
                </button>
                <img src={BRAND.logo} alt={BRAND.name} className="h-10 w-10 shrink-0 object-contain" />
                <div className="min-w-0">
                    <h2 className="display text-[1.7rem] font-extrabold text-ink sm:text-[2rem]">Create Captain Account</h2>
                    <p className="mt-1 text-[13px] text-ink-2">Your request is reviewed by our team before the account is created.</p>
                </div>
            </div>

            <form onSubmit={handleRegister}>
                <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                    {field('Captain Name',
                        <input name="captainName" type="text" required autoComplete="name" className={inputCls} placeholder={ex.captain} value={formData.captainName} onChange={handleChange} />)}
                    {field('Captain Mobile Number',
                        <input name="mobile" type="tel" inputMode="numeric" required pattern="[0-9]{10}" maxLength={10} autoComplete="tel-national" className={inputCls} placeholder={ex.mobile} value={formData.mobile} onChange={e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); handleChange(e); }} />)}
                    {field('Vice Captain Name',
                        <input name="viceCaptainName" type="text" required className={inputCls} placeholder={ex.viceCaptain} value={formData.viceCaptainName} onChange={handleChange} />)}
                    {field('Vice Captain Mobile Number',
                        <input name="viceCaptainMobile" type="tel" inputMode="numeric" required pattern="[0-9]{10}" maxLength={10} className={inputCls} placeholder="10-digit number" value={formData.viceCaptainMobile} onChange={e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); handleChange(e); }} />)}
                    {field('Captain Email ID',
                        <input name="email" type="email" required autoComplete="email" className={inputCls} placeholder={ex.email} value={formData.email} onChange={handleChange} />)}

                    {field(
                        <span className="flex items-center justify-between">Pin Code {pinLoading && <Loader2 size={12} className="animate-spin text-brand" />}</span>,
                        <input name="pincode" type="text" inputMode="numeric" required pattern="[1-9][0-9]{5}" maxLength={6} autoComplete="postal-code" className={`${inputCls} ${pinLoading ? 'animate-pulse' : ''}`} placeholder={ex.pin} value={formData.pincode} onChange={handleChange} />)}
                    {field('Town / Area',
                        <input name="town" type="text" required list="pin-areas" className={inputCls} placeholder={ex.town} value={formData.town} onChange={handleChange} />)}
                    {pinNote && (
                        <p className={`sm:col-span-2 -mt-1 text-[13px] font-medium ${pinNote.startsWith('Filled') ? 'text-ok' : 'text-warn'}`}>{pinNote}</p>
                    )}
                    <datalist id="pin-areas">{pinAreas.map(a => <option key={a} value={a} />)}</datalist>
                    {field('City',
                        <input name="city" type="text" required className={inputCls} placeholder={ex.city} value={formData.city} onChange={handleChange} />)}
                    {field('District',
                        <input name="district" type="text" required className={inputCls} placeholder={ex.district} value={formData.district} onChange={handleChange} />)}
                    {field('State',
                        <input name="state" type="text" required className={inputCls} placeholder={ex.state} value={formData.state} onChange={handleChange} />)}
                    {field('Full Address',
                        <textarea name="address" required rows={2} autoComplete="street-address" className={`${inputCls} h-auto py-3 resize-none`} placeholder="Building, street, landmark" value={formData.address} onChange={handleChange} />, true)}
                    {BRAND.registration.askSanghName && field('Sangh Name',
                        <input name="sanghName" type="text" required className={inputCls} placeholder="Sangh Name" value={formData.sanghName} onChange={handleChange} />)}
                    {BRAND.registration.askGroupName && field(
                        <>Vihar Group Name <span className="font-normal text-ink-3">(optional)</span></>,
                        <input name="viharGroupName" type="text" className={inputCls} placeholder="Vihar Seva Group" value={formData.viharGroupName} onChange={handleChange} />)}
                </div>

                <button
                    type="submit"
                    disabled={loading}
                    className="mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-full bg-brand text-[16px] font-semibold text-ink transition hover:bg-brand-600 active:translate-y-px disabled:opacity-60"
                >
                    {loading ? <Loader2 className="animate-spin" size={20} /> : 'Create Captain Account'}
                </button>
            </form>
        </div>
    );
};

export default RegisterAdmin;
