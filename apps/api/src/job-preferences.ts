// Preference effect on the professional job feed (PREFERENCES-CONTRACT-001).
// Preferences only re-order the feed: no job is hidden, and a professional
// without saved preferences (or with empty lists) gets the unchanged order.
export type FeedPreferences={preferredRoleIds:readonly string[];preferredCities:readonly string[]};
export type RankableJob={requiredRole?:string|null;workCity?:string|null};

// Same city key as preferences-input.ts: NFC, trimmed, collapsed spaces, pt-BR lower case.
export function cityKey(city:string):string{
  return city.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pt-BR');
}

export function preferenceScore(job:RankableJob,preferences:FeedPreferences):number{
  const roles=new Set(preferences.preferredRoleIds);
  const cities=new Set(preferences.preferredCities.map(cityKey));
  let score=0;
  if(job.requiredRole&&roles.has(job.requiredRole))score+=2;
  if(job.workCity&&cities.has(cityKey(job.workCity)))score+=1;
  return score;
}

export function rankJobsByPreferences<T extends RankableJob>(jobs:readonly T[],preferences:FeedPreferences|null|undefined):T[]{
  if(!preferences||(preferences.preferredRoleIds.length===0&&preferences.preferredCities.length===0))return [...jobs];
  return jobs
    .map((job,index)=>({job,index,score:preferenceScore(job,preferences)}))
    .sort((a,b)=>b.score-a.score||a.index-b.index)
    .map(entry=>entry.job);
}
