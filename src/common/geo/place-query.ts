/**
 * What to ask the map for when a person only typed where he lives ("Nagarbhavi, Bangalore", "Bagalkot, willing to relocate").
 * Null when the words name no place smaller than Bengaluru: a pin in the middle of the city would be a made-up distance.
 */
const CITY = /^(?:(?:north|south|east|west|central)\s+)?(?:bangalore|bengaluru|banglore|bengalore|bangaluru)(?:\s+(?:city|north|south|east|west|rural|urban))?$/i;
const NO_PLACE = /^(?:karnataka|india|village|town|city|any|all|nearby areas?|home|yes|no|na|nil)$/i;
/** Wishes, not where he lives. */
const WISH = /\b(?:any|anywhere|willing|relocat\w*|open to|wants?|works? in|prefer\w*|ready to)\b/i;
/** Towns far from Bengaluru: "Hubli, Bangalore" is somebody from Hubli. */
const TOWN = /\b(?:mysore|mysuru|mangalore|mangaluru|hubli|hubballi|dharwad|belgaum|belagavi|bellary|ballari|shimoga|shivamogga|shivamoga|davan?a?ngere|davanagere|hassan|tumkur|tumakuru|tumkuru|udupi|gulbarga|kalaburagi|bijapur|vijayapura?|bidar|raichur|koppal|gadag|haveri|hospet|hosapete|bagalkot|chitradurga|chi[ck]+a?magal(?:uru|ur)|madikeri|kodagu|mandya|kolar|karwar|yadgir|chamarajanagar\w*)\b/i;

export function placeQuery(locality: string | null | undefined): string | null {
  const text = (locality ?? '').replace(/\([^)]*\)?/g, ' ').split(';')[0];
  const parts = text.split(/,|\/|\bor\b|\band\b/i).map((p) => p.replace(/\s+/g, ' ').trim()).filter((p) => p && !WISH.test(p));
  const inCity = parts.some((p) => CITY.test(p));
  // "Bangalore or Mysore": both are fine for him, so neither is his place.
  if (inCity && /\bor\b/i.test(text)) return null;
  const places = parts.filter((p) => !CITY.test(p) && !NO_PLACE.test(p) && /[a-z]{2}/i.test(p));
  if (!places.length) return null;
  // Two names make one place clearer ("Agrahara, Mysore"); a longer list is places he would take, so the first one counts.
  const named = places.length > 2 ? places.slice(0, 1) : places;
  const town = named.some((p) => TOWN.test(p));
  return [...named, ...(inCity && !town ? ['Bengaluru'] : []), 'Karnataka'].join(', ');
}

/** Inside Karnataka's box: a wrong hit in another state is not used. */
export const inKarnataka = (p: { latitude: number; longitude: number }): boolean =>
  p.latitude >= 11.5 && p.latitude <= 18.5 && p.longitude >= 74 && p.longitude <= 78.6;
