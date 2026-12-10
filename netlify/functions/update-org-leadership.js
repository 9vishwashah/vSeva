import { createClient } from '@supabase/supabase-js';
import { withCors } from './_shared/cors.js';

// Lets a Captain (ORG_ADMIN) edit their own display name and their org's
// Vice Captain name. Both writes go through the service role because a
// Sevak's session has no "update organizations" RLS policy today, and this
// keeps the admin-role check server-verified rather than trusted from the client.
async function rawHandler(event) {
  try {
    if (event.httpMethod !== 'POST') {
      return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    const authHeader = event.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Missing Authorization header' }) };
    }
    const jwt = authHeader.replace('Bearer ', '');

    const supabaseAdmin = createClient(
      (process.env.SUPABASE_URL && process.env.SUPABASE_URL.includes('.supabase.co') ? process.env.SUPABASE_URL : process.env.VITE_SUPABASE_URL),
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(jwt);
    if (authError || !authData?.user) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Invalid token: ' + (authError?.message || 'User not found') }) };
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('role, organization_id')
      .eq('id', authData.user.id)
      .single();

    if (profileError || profile?.role !== 'admin') {
      return { statusCode: 403, body: JSON.stringify({ error: 'Admin access required' }) };
    }

    let body;
    try {
      body = JSON.parse(event.body || '{}');
    } catch (e) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON body' }) };
    }

    const { captainName, viceCaptainName, viceCaptainMobile, captainMobile, groupName, city, town, pincode } = body;
    const tenDigits = (v) => /^[0-9]{10}$/.test(String(v));
    if (captainMobile !== undefined && !tenDigits(captainMobile)) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Captain mobile number must be 10 digits.' }) };
    }
    if (groupName !== undefined && !String(groupName).trim()) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Group name is required.' }) };
    }
    if (pincode !== undefined && pincode !== '' && !/^[1-9][0-9]{5}$/.test(String(pincode))) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Pin code must be 6 digits.' }) };
    }
    if (viceCaptainMobile !== undefined && viceCaptainMobile !== '' && !/^[0-9]{10}$/.test(String(viceCaptainMobile))) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Vice Captain mobile number must be 10 digits.' }) };
    }

    // The Captain's own name and contact number (a Captain signs in with their email, not this number)
    const profileUpdate = {};
    if (captainName !== undefined) profileUpdate.full_name = String(captainName).trim().slice(0, 120);
    if (captainMobile !== undefined) profileUpdate.mobile = String(captainMobile);
    if (Object.keys(profileUpdate).length) {
      const { error } = await supabaseAdmin
        .from('profiles')
        .update(profileUpdate)
        .eq('id', authData.user.id);
      if (error) throw error;
    }
    // The group's name, town / area, city and pin code (shown on the Sevak ID card and its scan page)
    const orgUpdate = {};
    if (groupName !== undefined) orgUpdate.name = String(groupName).trim().slice(0, 120);
    if (city !== undefined) orgUpdate.city = String(city).trim().slice(0, 80) || null;
    if (town !== undefined) orgUpdate.town = String(town).trim().slice(0, 80) || null;
    if (pincode !== undefined) orgUpdate.pincode = String(pincode).trim() || null;
    if (Object.keys(orgUpdate).length) {
      const { error } = await supabaseAdmin
        .from('organizations')
        .update(orgUpdate)
        .eq('id', profile.organization_id);
      if (error) throw error;
    }

    if (viceCaptainName !== undefined) {
      const { error } = await supabaseAdmin
        .from('organizations')
        .update({ vice_captain_name: viceCaptainName || null })
        .eq('id', profile.organization_id);
      if (error) throw error;
    }
    // Separate write: needs scripts/add_vice_captain_mobile.sql, and must never block saving the names above.
    if (viceCaptainMobile !== undefined) {
      const { error } = await supabaseAdmin
        .from('organizations')
        .update({ vice_captain_mobile: viceCaptainMobile || null })
        .eq('id', profile.organization_id);
      if (error) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Names saved, but the Vice Captain mobile could not be saved yet (database update pending).' }) };
      }
    }

    return { statusCode: 200, body: JSON.stringify({ success: true }) };
  } catch (err) {
    console.error(err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message || 'Internal Server Error' }) };
  }
}

export const handler = withCors(rawHandler);
