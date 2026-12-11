import type { AreaRoute } from '../types';
import { messageText } from './messageTemplates';

// Google Maps' "Share" button copies text like "Check out this route https://maps.app.goo.gl/xyz", so take
// the first https link out of whatever was pasted. Returns null when there is none.
export function extractMapsUrl(pasted: string): string | null {
  const match = (pasted || '').match(/https:\/\/[^\s<>"']+/i);
  return match ? match[0].replace(/[),.;]+$/, '') : null;
}

export const formatRoute = (r: Pick<AreaRoute, 'from_name' | 'to_name' | 'via'>) =>
  r.via ? `${r.from_name} → ${r.to_name} (via ${r.via})` : `${r.from_name} → ${r.to_name}`;

// The message a Captain sends to the Vihar group on WhatsApp for one route (wording: services/messageTemplates.ts).
export function routeWhatsAppMessage(r: AreaRoute, groupName?: string): string {
  return messageText('route', { from: r.from_name, to: r.to_name, via: r.via, km: r.distance_km || '', map_link: r.maps_url, group: groupName });
}
