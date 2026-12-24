(() => {
if(window.__channelPilotInstalled)return;window.__channelPilotInstalled=true;
const HOME="https://www.youtube.com/",KEY="cpSession";
let session=null,healthTimer=null,observer=null,observerTimer=null,busy=false,lastVideo=null,engagementTimer=null,recommendationScanActive=false,contextInvalidated=false;
const wait=ms=>new Promise(r=>setTimeout(r,ms)), norm=s=>(s||"").toLowerCase().replace(/\s+/g," ").trim();
const fmt=n=>Number.isFinite(n)&&n>=0?`${Math.floor(Math.ceil(n)/60)}:${String(Math.ceil(n)%60).padStart(2,"0")}`:"—";
function parseTarget(raw){const channelId=raw.match(/\/channel\/(UC[\w-]+)/i)?.[1]||"",handle=raw.match(/@[\p{L}\p{N}._-]+/u)?.[0]||"",name=raw.replace(/^https?:\/\/(www\.)?youtube\.com\//i,"").replace(/^@/,"").split("/")[0];return{raw,channelId,handle:norm(handle),name:norm(name)}}
function parseTargets(raw){const items=raw.split(/[\n,;]+/).map(value=>value.trim()).filter(Boolean).slice(0,10);const seen=new Set();return items.map(parseTarget).filter(target=>{const key=target.channelId||target.handle||target.name;if(!key||seen.has(key))return false;seen.add(key);return true})}
function targets(){return session?.targets?.length?session.targets:session?.target?[session.target]:[]}
function player(){return document.querySelector("video.html5-main-video")||document.querySelector("ytd-player video")||document.querySelector("video")}
function remaining(){const v=player();return v&&Number.isFinite(v.duration)?Math.max(0,v.duration-v.currentTime):NaN}
async function save(){
 if(!session)return;
 try{
  await chrome.storage.local.set({[KEY]:session,cpStatus:session.status,cpMessage:session.message||"",cpScanPasses:session.scans||0,cpPlayed:session.played||0,cpRemaining:fmt(remaining()),cpIntervalSeconds:session.interval,cpVolumePercent:session.volumePercent??1,cpTarget:targets().map(target=>target.raw).join("\n"),cpEngagement:session.engagement});
 }catch(error){
  // Reloading or disabling the extension invalidates existing page scripts.
  // Stop this stale instance and suppress only that expected lifecycle error.
  if(/context invalidated|extension context/i.test(error?.message||"")){
   stopTimers();
   contextInvalidated=true;
   return;
  }
  console.error("ChannelPilot could not save its status.",error);
 }
}
function say(status,msg){if(!session)return;session.status=status;session.message=msg;save()}
function updateMessage(msg){if(!session)return;session.message=msg;save()}
function stopTimers(){if(healthTimer)clearInterval(healthTimer);if(observer)observer.disconnect();if(observerTimer)clearTimeout(observerTimer);if(engagementTimer)clearTimeout(engagementTimer);healthTimer=null;observer=null;observerTimer=null;engagementTimer=null}
async function nav(url,phase){if(!session||session.status==="Stopped")return;session.phase=phase;await save();location.href=url}
function hrefMatchesTarget(href){
 let path='';try{path=decodeURIComponent(new URL(href,location.origin).pathname)}catch{return false}
 const id=path.match(/\/channel\/(UC[\w-]+)/i)?.[1]||'';
 const handle=path.match(/\/@([\p{L}\p{N}._-]+)/iu)?.[1]||'';
 return targets().some(target=>{
  const profile=session?.channelProfiles?.[targetKey(target)];
  const ids=[target.channelId,profile?.id].filter(Boolean);
  const handles=[target.handle?.replace(/^@/,''),profile?.handle?.replace(/^@/,'')].filter(Boolean);
  if(id&&ids.some(value=>value.toLowerCase()===id.toLowerCase()))return true;
  if(handle&&handles.some(value=>norm(value)===norm(handle)))return true;
  return !!handle&&!!target.name&&norm(handle)===target.name;
 });
}
function info(node){
 const card=node?.closest?.('ytd-rich-item-renderer,ytd-video-renderer,ytd-grid-video-renderer,ytd-compact-video-renderer,ytd-playlist-video-renderer,ytd-rich-grid-media,ytd-channel-renderer,yt-lockup-view-model,yt-lockup-metadata-view-model,yt-content-metadata-view-model')||node;
 const channelLinkSelectors=[
  'ytd-channel-name a[href]','#byline-container a[href]','#channel-name a[href]','a#channel-name[href]',
  'a[href*="/channel/"]','a[href*="/@"]','a[href*="/c/"]','a[href*="/user/"]',
 ];
 const allAnchors=[...(card?.querySelectorAll?.('a[href]')||[])];
 if(node?.matches?.('a[href]'))allAnchors.unshift(node);
 let channelAnchor=allAnchors.find(anchor=>hrefMatchesTarget(anchor.getAttribute('href')||''))||null;
 if(!channelAnchor)for(const selector of channelLinkSelectors){channelAnchor=card?.querySelector?.(selector);if(channelAnchor)break;}

 const href=channelAnchor?.getAttribute('href')||'';
 let path=href;
 try{path=decodeURIComponent(new URL(href,location.origin).pathname);}catch{}
 const handle=path.match(/\/@([\p{L}\p{N}._-]+)/iu)?.[1]||'';
 const channelId=path.match(/\/channel\/(UC[\w-]+)/i)?.[1]||card?.getAttribute?.('channel-id')||card?.getAttribute?.('data-channel-id')||rendererChannelId(card);
  const nameElement=card?.querySelector?.(
   'ytd-channel-name #text,#channel-name #text,#channel-name,#byline-container #text,yt-content-metadata-view-model a[href*="/@"],.ytContentMetadataViewModelMetadataRow'
  );
  const metadataRow=card?.querySelector?.('.ytContentMetadataViewModelMetadataRow,.yt-content-metadata-view-model__metadata-row');
  const label=cleanChannelLabel(
   nameElement?.textContent||rendererChannelName(card)||channelAnchor?.getAttribute('title')||channelAnchor?.textContent||metadataRow?.textContent||''
  );
 return {
  href,
  id:channelId,
  handle:handle?norm(`@${handle}`):'',
  name:norm(label),
 };
}
function cleanChannelLabel(value){
 let text=(value||'').replace(/\s+/g,' ').trim();
 text=text.replace(/\s*auto[- ]dubbed\b.*$/i,'').replace(/\s* dubbed\b.*$/i,'');
 text=text.replace(/\s+\d+(?:\.\d+)?\s*[kmb]?\s+\d+(?:\.\d+)?\s*(?:mo|s|m|h|d|w|y)\s+ago\b.*$/i,'');
 text=text.replace(/\s+\d+(?:\.\d+)?\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|secs?|mins?|hrs?|d|w|mo|y)\s+ago\b.*$/i,'');
 text=text.replace(/\s+\d+(?:\.\d+)?\s*[kmb]?\s+(?:views?|watching)\b.*$/i,'');
 return text.trim();
}
function rendererChannelId(card){
 const roots=[card?.data,card?.__data?.data,card?.__data,card?.__dataHost?.data].filter(Boolean);
 const stack=roots.map(value=>({value,key:''}));
 const visited=new WeakSet();
 let inspected=0;
 while(stack.length&&inspected<800){
  const {value,key}=stack.pop();
  if(!value||typeof value!=='object'||visited.has(value))continue;
  visited.add(value);inspected++;
   if(typeof value==='string'&&/^(channelId|browseId)$/i.test(key)&&/^UC[\w-]{20,}$/i.test(value))return value;
  if(Array.isArray(value)){for(const child of value)stack.push({value:child,key});continue;}
  for(const [childKey,child] of Object.entries(value)){
    if(typeof child==='string'&&/^UC[\w-]{20,}$/i.test(child))return child;
   if(child&&typeof child==='object')stack.push({value:child,key:childKey});
  }
 }
 return '';
}
function rendererChannelName(card){
 const roots=[card?.data,card?.__data?.data,card?.__data,card?.__dataHost?.data].filter(Boolean);
 const stack=roots.map(value=>({value,key:''}));
 const visited=new WeakSet();
 let inspected=0;
 while(stack.length&&inspected<800){
  const {value,key}=stack.pop();
  if(!value||typeof value!=='object'||visited.has(value))continue;
  visited.add(value);inspected++;
  if(/^(ownerText|shortBylineText|channelName|authorText)$/i.test(key)){
   const runs=value.runs||value.simpleText&&[{text:value.simpleText}];
   const text=runs?.map(run=>run.text||'').join('').trim();
   if(text)return text;
  }
  if(Array.isArray(value)){for(const child of value)stack.push({value:child,key});continue;}
  for(const [childKey,child] of Object.entries(value))if(child&&typeof child==='object')stack.push({value:child,key:childKey});
 }
 return '';
}
function targetKey(target){return target.channelId||target.handle||target.name}
function cacheChannelProfile(i,target){
 if(!session)return;
 session.channelProfiles||={};
 const key=targetKey(target),old=session.channelProfiles[key]||{};
 session.channelProfiles[key]={id:i.id||old.id||'',handle:i.handle||old.handle||'',name:i.name||old.name||''};
}
function matchesTarget(i,target){
 const direct=target.channelId?!!i.id&&target.channelId.toLowerCase()===i.id.toLowerCase()
  :target.handle?i.handle?target.handle===i.handle:!!norm(target.handle.replace(/^@/,''))&&i.name===norm(target.handle.replace(/^@/,''))
  :!!target.name&&(i.name===target.name||norm(i.handle.replace(/^@/,''))===target.name);
 if(direct){cacheChannelProfile(i,target);return true;}
 const profile=session?.channelProfiles?.[targetKey(target)];
 if(!profile)return false;
 return !!(
  (i.id&&profile.id&&i.id.toLowerCase()===profile.id.toLowerCase())||
  (i.handle&&profile.handle&&i.handle===profile.handle)||
  (i.name&&profile.name&&i.name===profile.name)
 );
}
function matches(i){return targets().some(target=>matchesTarget(i,target))}
function cards(root=document){
 const out=[],seen=new Set();
  for(const a of root.querySelectorAll('a[href*="/watch"]')){
  let id;try{id=new URL(a.href,location.origin).searchParams.get('v')}catch{}
  if(!id||seen.has(id))continue;seen.add(id);
  const c=a.closest('ytd-rich-item-renderer,ytd-video-renderer,ytd-grid-video-renderer,ytd-compact-video-renderer,ytd-playlist-video-renderer,ytd-rich-grid-media,ytd-reel-item-renderer,ytm-video-with-context-renderer,yt-lockup-view-model,yt-lockup-metadata-view-model,yt-content-metadata-view-model')||a.parentElement?.parentElement;
  if(c)out.push({id,url:`https://www.youtube.com/watch?v=${id}`,card:c,title:c.querySelector('#video-title')?.textContent?.trim()||a.getAttribute('title')||'YouTube video'});
 }
 return out;
}
function channelPage(){const path=decodeURIComponent(location.pathname);const n=norm(document.querySelector('ytd-channel-name #text,#channel-header #channel-name,#channel-name #text')?.textContent);return targets().some(target=>(target.channelId&&path.toLowerCase().includes(target.channelId.toLowerCase()))||(target.handle&&norm(path).includes(target.handle))||(target.name&&n===target.name))}
function watchInfo(){const owner=document.querySelector('ytd-video-owner-renderer,#owner,ytd-watch-metadata');return owner?info(owner):{href:'',id:'',handle:'',name:''}}
function choose(root=document,{allowSeen=false}={}){for(const x of cards(root)){if(x.id===session.current||(!allowSeen&&session.seen.includes(x.id)))continue;const channel=info(x.card);if((session.phase==='channel'&&channelPage())||matches(channel))return x}return null}
function play(x,source){if(!x)return false;if(!session.seen.includes(x.id))session.seen.push(x.id);if(session.current!==x.id)session.endingHandled=false;session.current=x.id;session.source=source;say("Running",`Found target video in ${source}. Opening it…`);nav(x.url,"playing");return true}
async function scanOne(){if(!session||session.status!=="Running")return null;session.scans++;await save();const x=choose();if(x)play(x,session.phase);return x}
function targetSearchTerm(target){return target.handle||target.name||target.raw}
function searchURL(q){const term=q||targetSearchTerm(targets()[0]);return "https://www.youtube.com/results?search_query="+encodeURIComponent(term)}
async function homeScan(){session.phase='home';say('Running','Scanning currently loaded Home videos…');await wait(500);if(await scanOne())return;session.searchIndex=0;await nav(searchURL(targetSearchTerm(targets()[0])),'search')}
function recRoots(){
 const roots=[...document.querySelectorAll('#related,ytd-watch-next-secondary-results-renderer,ytd-watch-next-results-renderer,#secondary,yt-watch-next-secondary-results-renderer')];
 roots.push(document);
 return [...new Set(roots)];
}
function recCandidate(){for(const root of recRoots()){const candidate=choose(root,{allowSeen:true});if(candidate)return candidate;}return null}
function recSnapshot(){
 const items=new Map();
 for(const root of recRoots())for(const item of cards(root))if(!items.has(item.id))items.set(item.id,item);
 const identities=[];
 for(const item of items.values()){
  const channel=info(item.card),label=channel.handle||channel.name||channel.id;
  if(label&&!identities.includes(label))identities.push(label);
  if(identities.length>=4)break;
 }
 return {count:items.size,identities};
}
function rememberLoadedRecommendation(){
 const candidate=recCandidate();
 if(candidate)session.pendingRecommendation={id:candidate.id,url:candidate.url};
 return candidate;
}
async function recommendations(reason='Video ended. Scanning recommendations before returning Home…'){
 if(!session||session.status!=='Running'||recommendationScanActive)return;
 recommendationScanActive=true;
 try{
 session.phase='recommendations';say('Running',reason);
 const pending=session.pendingRecommendation;
  if(pending&&pending.id!==session.current){play(pending,'recommendations');return;}
 const snapshot=recSnapshot();
 say('Running',`Scanning loaded recommendations · ${snapshot.count} videos · ${snapshot.identities.join(', ')||'channel info unavailable'}`);
 const x=recCandidate();if(x){play(x,'recommendations');return;}
 await nav(HOME,'home');
 }finally{
  recommendationScanActive=false;
 }
}
async function handleVideoEnded(){
 if(!session||session.status!=='Running'||session.endingHandled)return;
 session.endingHandled=true;
 disableYouTubeAutoplay();
 session.played++;
 removeEngagementPanel();
 save();
 await recommendations('Video finished. Finding a target-channel video in recommendations…');
}

function engagementButtons(){
 const like=document.querySelector('ytd-watch-metadata ytd-segmented-like-dislike-button-renderer #segmented-like-button button, ytd-segmented-like-dislike-button-renderer #like-button button, #top-level-buttons-computed ytd-toggle-button-renderer#like-button button');
 const subscribe=document.querySelector('ytd-watch-metadata ytd-subscribe-button-renderer button, ytd-subscribe-button-renderer button');
 const likeLabel=(like?.getAttribute('aria-label')||like?.innerText||'').toLowerCase();
 const likePressed=like?.getAttribute('aria-pressed')==='true'||likeLabel.includes('unlike');
 const subLabel=(subscribe?.getAttribute('aria-label')||subscribe?.innerText||'').toLowerCase();
 const subscribed=!!subscribe&&(subLabel.includes('subscribed')||subLabel.includes('unsubscribe')||subscribe.getAttribute('aria-pressed')==='true');
 return {like,subscribe,liked:likePressed,subscribed};
}
function removeEngagementPanel(){document.getElementById('channelpilot-engagement')?.remove()}
function showEngagementPanel(){
 const state=engagementButtons(),cfg=session?.engagement||{};
 const needLike=cfg.enableLike!==false&&!state.liked&&!session.engagementLiked&&!!state.like;
 const needSub=cfg.enableSubscribe!==false&&!state.subscribed&&!session.engagementSubscribed&&!!state.subscribe;
 if((cfg.enableLike!==false&&!state.like)||(cfg.enableSubscribe!==false&&!state.subscribe)){if(engagementTimer)clearTimeout(engagementTimer);engagementTimer=setTimeout(()=>{if(session?.status==='Running'&&location.pathname==='/watch')showEngagementPanel()},2000);return}
 if(!needLike&&!needSub){removeEngagementPanel();session.engagementPromptDone=true;save();return}
 let host=document.getElementById('channelpilot-engagement');if(!host){host=document.createElement('div');host.id='channelpilot-engagement';host.style.cssText='position:fixed;z-index:2147483647;top:84px;right:20px;width:310px;background:#fff;color:#17212b;border:1px solid #e2e7ed;border-radius:14px;box-shadow:0 12px 38px #0003;font:13px/1.4 Arial,sans-serif;padding:15px';document.documentElement.appendChild(host)}
 host.innerHTML='';const title=document.createElement('div');title.textContent='ChannelPilot · Your approval needed';title.style.cssText='font-weight:700;font-size:14px;margin-bottom:6px';host.appendChild(title);
 const desc=document.createElement('div');desc.textContent='You have watched this video for the selected random time. Choose each action you want to approve.';desc.style.cssText='color:#66717d;font-size:11px;margin-bottom:12px';host.appendChild(desc);
 const add=(label,action,disabled=false)=>{const b=document.createElement('button');b.textContent=label;b.disabled=disabled;b.style.cssText='display:block;width:100%;padding:10px;margin:7px 0;border:0;border-radius:8px;background:'+(disabled?'#edf0f2':'#e53935')+';color:'+(disabled?'#697582':'white')+';font-weight:700;cursor:'+(disabled?'default':'pointer');b.addEventListener('click',action);host.appendChild(b)};
 if(needLike)add('Confirm Like',()=>{const fresh=engagementButtons();if(fresh.like&&!fresh.liked)fresh.like.click();session.engagementLiked=true;save();showEngagementPanel()});
 else if(cfg.enableLike!==false)add((state.liked||session.engagementLiked)?'Like confirmed / already liked':'Like unavailable',()=>{},true);
 if(needSub)add('Confirm Subscribe',()=>{const fresh=engagementButtons();if(fresh.subscribe&&!fresh.subscribed)fresh.subscribe.click();session.engagementSubscribed=true;save();showEngagementPanel()});
 else if(cfg.enableSubscribe!==false)add((state.subscribed||session.engagementSubscribed)?'Subscribed / already subscribed':'Subscribe unavailable',()=>{},true);
 const close=document.createElement('button');close.textContent='Not now';close.style.cssText='display:block;width:100%;padding:8px;margin-top:8px;border:1px solid #e2e7ed;border-radius:8px;background:#fff;color:#596573;cursor:pointer';close.onclick=()=>{session.engagementPromptDone=true;save();removeEngagementPanel()};host.appendChild(close);
}
function scheduleEngagementPrompt(v){
 if(!session||contextInvalidated||session.status!=="Running")return;
 const cfg=session?.engagement||{};if(cfg.enableLike===false&&cfg.enableSubscribe===false)return;
 const id=new URL(location.href).searchParams.get('v');if(!id)return;
 if(session.engagementVideoId!==id){if(engagementTimer)clearTimeout(engagementTimer);const min=Math.max(5,Number(cfg.minWatchSeconds)||30),max=Math.max(min,Number(cfg.maxWatchSeconds)||90),delay=Math.floor(min+Math.random()*(max-min+1));session.engagementVideoId=id;session.engagementDueAt=Date.now()+delay*1000;session.engagementPromptDone=false;save();}
 if(session.engagementPromptDone)return;
 const remaining=Math.max(0,(session.engagementDueAt||Date.now())-Date.now());if(engagementTimer)clearTimeout(engagementTimer);
 if(remaining===0){showEngagementPanel();return}
 engagementTimer=setTimeout(()=>{if(!contextInvalidated&&session?.status==='Running'&&location.pathname==='/watch'&&!player()?.paused)showEngagementPanel()},remaining);
}
function applyVolume(v){if(!v)return;const volume=Math.max(0.001,Math.min(1,(Number(session?.volumePercent)||1)/100));v.muted=false;v.volume=volume;if(lastVideo!==v){lastVideo=v;v.addEventListener("volumechange",()=>{if(session?.status==="Running"){if(v.muted)v.muted=false;if(Math.abs(v.volume-volume)>.0001)v.volume=volume}})}}
function disableYouTubeAutoplay(){
 const toggle=document.querySelector('button.ytp-autonav-toggle-button,[data-testid="autoplay-toggle"]');
 if(!toggle)return;
 const label=`${toggle.getAttribute('aria-label')||''} ${toggle.getAttribute('title')||''}`.toLowerCase();
 const enabled=toggle.getAttribute('aria-checked')==='true'||/autoplay is on|turn off autoplay/.test(label);
 if(enabled)toggle.click();
}
async function watchCheck(){
 const v=player();if(!v){say('Running','Waiting for YouTube player…');return;}
 applyVolume(v);
 disableYouTubeAutoplay();
 if(!v.__cpBound){v.__cpBound=true;v.addEventListener('ended',()=>{handleVideoEnded().catch(error=>{console.error('ChannelPilot could not start the end-of-video scan.',error);updateMessage('Video ended, but scanning failed. Retrying on the next check…')})});}
 const videoId=new URL(location.href).searchParams.get('v');
 if(session.current!==videoId){session.current=videoId;session.endingHandled=false;session.pendingRecommendation=null;}
 const targetVideo=matches(watchInfo());
 if(v.ended){rememberLoadedRecommendation();await handleVideoEnded();return;}
 if(!targetVideo){
  rememberLoadedRecommendation();
  say('Running',`This video is not from the target channel. Finding a target video in recommendations… Remaining ${fmt(Number.isFinite(v.duration)?Math.max(0,v.duration-v.currentTime):NaN)}.`);
  await recommendations('Current video is from another channel. Scanning recommendations for the target…');
  return;
 }
 // Inspect already-loaded recommendations while this video plays. Keep the
 // match pending so playback is never interrupted; handleVideoEnded opens it.
 rememberLoadedRecommendation();
 const rem=Number.isFinite(v.duration)?Math.max(0,v.duration-v.currentTime):NaN;
 say('Running',`Target video verified. Remaining ${fmt(rem)}.`);
 if(!v.paused)scheduleEngagementPrompt(v);
 if(v.paused)v.play().catch(()=>updateMessage('Autoplay is blocked. Click Play once; ChannelPilot will keep checking.'));
}
async function searchScan(){
 // Let the current results finish hydrating, then scan only the loaded cards.
 await wait(500);
 if(await scanOne())return;
  session.searchIndex=session.searchIndex||0;
  if(session.searchIndex+1<targets().length){
   session.searchIndex++;
   await nav(searchURL(targetSearchTerm(targets()[session.searchIndex])),'search');
   return;
  }
 const link=channelLink();if(link){await nav(link.replace(/\/$/,'')+'/videos','channel');return;}
  say('Running','No target video in search results. Trying target channel pages…');
  await openNextTargetChannel();
}
function channelLink(){
 const nodes=document.querySelectorAll('ytd-channel-renderer,ytd-video-renderer,ytd-rich-item-renderer,ytd-rich-grid-media');
 for(const node of nodes){const i=info(node);if(matches(i)&&i.href)return new URL(i.href,location.origin).href;}
 return '';
}
async function openNextTargetChannel(){
 const path=decodeURIComponent(location.pathname).toLowerCase();
 const list=targets();
 while((session.channelFallbackIndex||0)<list.length){
  const target=list[session.channelFallbackIndex||0];
  session.channelFallbackIndex=(session.channelFallbackIndex||0)+1;
  if(target.handle&&path.includes(target.handle))continue;
  if(target.channelId&&path.includes(target.channelId.toLowerCase()))continue;
  const url=target.handle?`https://www.youtube.com/${target.handle}/videos`:target.channelId?`https://www.youtube.com/channel/${target.channelId}/videos`:'';
  if(url){await nav(url,'channel');return;}
 }
 say('Needs channel URL','Could not open the remaining channel pages. Add channel handles or channel URLs for reliable matching.');
}
async function channelScan(){if(!channelPage()){const link=channelLink();if(link){nav(link.replace(/\/$/,"")+"/videos","channel");return}await openNextTargetChannel();return}await wait(500);if(await scanOne())return;await openNextTargetChannel()}
async function discover(){if(!session||session.status!=="Running")return;if(location.pathname==="/watch"){await watchCheck();return}if(location.pathname==="/"||session.phase==="home"){await homeScan();return}if(location.pathname==="/results"){if(session.phase==="search-channel"){const l=channelLink();if(l)nav(l.replace(/\/$/,"")+"/videos","channel");else say("Needs channel URL","Channel not uniquely identified. Please use its @handle or channel URL.");}else await searchScan();return}if(session.phase==="channel"||/\/(videos|featured)$/.test(location.pathname)){await channelScan();return}nav(HOME,"home")}
async function health(){if(contextInvalidated||!session||session.status!=="Running"||busy)return;busy=true;try{if(location.pathname==="/watch")await watchCheck();else await discover()}catch(e){console.error("ChannelPilot scan failed; it will retry.",e);updateMessage("Temporary scan issue. Retrying on the next check…") }finally{busy=false}}
function timers(){stopTimers();healthTimer=setInterval(health,session.interval*1000);observer=new MutationObserver(()=>{if(session?.status!=="Running"||contextInvalidated)return;if(observerTimer)clearTimeout(observerTimer);observerTimer=setTimeout(()=>{observerTimer=null;if(!session||session.status!=="Running")return;if(location.pathname==="/watch"){if(rememberLoadedRecommendation())save();}else if(!busy&&(location.pathname==="/results"||session.phase==="channel"))health()},700)});observer.observe(document.documentElement,{childList:true,subtree:true})}
async function start(channel,interval,volumePercent=1,engagement={}){stopTimers();const parsedTargets=parseTargets(channel);if(!parsedTargets.length){say('Needs channel URL','Enter at least one valid channel handle or URL.');return}session={target:parsedTargets[0],targets:parsedTargets,channelProfiles:{},searchIndex:0,channelFallbackIndex:0,engagement:{enableLike:engagement.enableLike!==false,enableSubscribe:engagement.enableSubscribe!==false,minWatchSeconds:Math.max(5,Number(engagement.minWatchSeconds)||30),maxWatchSeconds:Math.max(Math.max(5,Number(engagement.minWatchSeconds)||30),Number(engagement.maxWatchSeconds)||90),confirmationRequired:true},interval:Math.max(5,Math.min(300,Number(interval)||15)),volumePercent:Math.max(0.1,Math.min(100,Number(volumePercent)||1)),status:"Running",phase:"home",seen:[],played:0,scans:0,started:Date.now()};await save();timers();if(location.pathname!=="/"||location.search)nav(HOME,"home");else await discover()}
async function control(action){if(!session){const d=await chrome.storage.local.get(KEY);session=d[KEY]}if(!session)return;if(action==="STOP"){session.status="Stopped";stopTimers();say("Stopped","ChannelPilot stopped.");await save()}else if(action==="PAUSE"){session.status="Paused";stopTimers();player()?.pause();say("Paused","ChannelPilot paused.");await save()}else if(action==="RESUME"){session.status="Running";await save();timers();if(location.pathname==="/watch")await watchCheck();else await discover()}}
chrome.runtime.onMessage.addListener(m=>{if(m?.type==="CONTROL"){if(m.action==="SET_VOLUME"){if(session){session.volumePercent=Math.max(0.1,Math.min(100,Number(m.volumePercent)||1));save();const v=player();if(v){v.muted=false;v.volume=session.volumePercent/100} }else chrome.storage.local.set({cpVolumePercent:Math.max(0.1,Math.min(100,Number(m.volumePercent)||1))}).catch(()=>{});}else control(m.action).catch(error=>{if(!/context invalidated|extension context/i.test(error?.message||""))console.error("ChannelPilot control failed.",error)})}});
(async()=>{const d=await chrome.storage.local.get(["cpPendingStart",KEY]);if(d.cpPendingStart){const p=d.cpPendingStart;await chrome.storage.local.remove("cpPendingStart");await start(p.channel,p.intervalSeconds,p.volumePercent,p.engagement);return}if(d[KEY]&&["Running","Paused","Needs interaction","Error"].includes(d[KEY].status)){session=d[KEY];if(session.status==="Needs interaction"||session.status==="Error"){session.status="Running";session.message="Resuming ChannelPilot checks…";await save()}if(session.status==="Running"){timers();await wait(600);await health()}}})().catch(error=>{if(!/context invalidated|extension context/i.test(error?.message||""))console.error("ChannelPilot could not initialize.",error)});
})();
