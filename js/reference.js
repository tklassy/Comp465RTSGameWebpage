(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const data = JSON.parse(byId('reference-data').textContent);
  const games = new Map(data.games.map(g => [g.id, g]));
  const {search, game, faction, role, group, clear, expand, status} =
    Object.fromEntries(['search','game','faction','role','group','clear','expand','status'].map(k => [k, byId(k)]));
  const switches = [...document.querySelectorAll('.reference-sections [data-view]')];
  const views = ['units','buildings'];
  const aliases = {
    aok:'aoe2 aoe ii age of empires 2', gen:'command and conquer generals cnc', ra:'ra2 command and conquer red alert 2',
    sc:'sc1 brood war bw', sc2:'sc2 starcraft 2 lotv', wc3:'wc3 warcraft 3 tft', dune:'dune2k',
    td:'cnc command and conquer gold', halo:'hw halo wars 1', coh:'coh1'
  };
  const families = {
    'Economy and logistics': ['Workers, trade, transport and repairs','M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5v4'],
    'Scouting and special operations': ['Scouts, detectors, spies and capture units','M2 12Q12 -3 22 12Q12 27 2 12Z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z'],
    'Ground combat': ['Infantry, cavalry, armored vehicles and siege units','M4 3h3v3h3V3h4v3h3V3h3v6l-2 2 1 9H5l1-9-2-2Z M6 11h12 M10 20v-4a2 2 0 0 1 4 0v4'],
    'Air and naval combat': ['Aircraft, surface ships and submarines','M12 7v14 M15 4a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M7 10h10 M2 14c2 5 5 6 10 8 5-2 8-3 10-8 M2 18v-4l4 1 M22 18v-4l-4 1'],
    'Command and abilities': ['Leaders, support units, crowd control and summons','M5 22V3 M5 4c5-5 9 4 15-1v11c-6 5-10-4-15 1'],
    'Base building and technology': ['Headquarters, construction, unlocks and research','M3 21h18 M5 21V9l7-6 7 6v12 M2 11l10-9 10 9 M10 21v-7h4v7 M11 10h2'],
    'Unit production': ['Barracks, factories, airfields, docks and hero recruitment','M3 21V4h4v9l7-5v5l7-5v13Z M7 17h2 M14 17h3'],
    'Defense and map control': ['Walls, towers, garrisons, vision and objectives','M12 2c3 2 6 3 9 3v6c0 5-4 9-9 11-5-2-9-6-9-11V5c3 0 6-1 9-3Z M12 2v20'],
    'Support and abilities': ['Repairs, healing, transport, special powers and shops','M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z']
  };
  const compare = new Intl.Collator('en',{numeric:true,sensitivity:'base'}).compare;
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  function el(tag, cls='', text='') {
    const e=document.createElement(tag);
    if(cls) e.className=cls;
    if(text) e.textContent=text;
    return e;
  }
  const count = (n, type) => n+' '+(n===1?type.slice(0,-1):type);
  const roleMap = type => data[type].roles;
  const rows = type => data[type].entries;
  const label = (k,type) => roleMap(type)[k].name;
  let current = location.hash==='#buildings'?'buildings':'units';
  const wordIndex=new Map();
  for (const type of views) {
    for (const r of rows(type)) {
      const g=games.get(r.game);
      wordIndex.set(r,norm([r.name,g.name,g.edition,aliases[r.game],r.faction,r.note,r.access,
        ...r.roles.flatMap(k=>[label(k,type),roleMap(type)[k].group])].join(' ')));
    }
  }
  function options(select, placeholder, pairs) {
    const value=select.value;
    select.replaceChildren(new Option(placeholder,''));
    for (const [key,name] of pairs) select.add(new Option(name,key));
    if (pairs.some(([k])=>k===value)) select.value=value;
  }
  options(game,'All games',data.games.map(g=>[g.id,g.name]));
  function setFactions() {
    const names = [...new Set(rows(current).filter(r=>!game.value||game.value===r.game).map(r=>r.faction))].sort(compare);
    options(faction,'All factions',names.map(s=>[s,s]));
  }
  function setRoles() {
    const active=role.value, sections=new Map();
    role.replaceChildren(new Option('All roles',''));
    for (const [k,info] of Object.entries(roleMap(current))) {
      if (!sections.has(info.group)) {
        const opt = el('optgroup');
        opt.label=info.group;
        role.append(opt);
        sections.set(info.group,opt);
      }
      const n=rows(current).filter(r=>(!game.value||game.value===r.game)&&
        (!faction.value||faction.value===r.faction)&&r.roles.includes(k)).length;
      const option=new Option(info.name+' ('+n+')',k);
      option.title=info.description;
      option.disabled=n===0;
      sections.get(info.group).append(option);
    }
    if (active && [...role.options].some(o=>o.value===active&&!o.disabled)) role.value=active;
  }
  function icon(path) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','group-icon');
    svg.setAttribute('aria-hidden','true');
    const drawing=document.createElementNS(svg.namespaceURI,'path');
    drawing.setAttribute('d',path);
    svg.append(drawing);
    return svg;
  }
  function disclosure(title,subtitle,total='',path='',isChild=false) {
    const box=el('details',isChild?'sub-entry':'date-entry');
    const summary=el('summary');
    if (path) summary.append(icon(path));
    const text=el('span','topic');
    text.append(el('span','topic-name',title));
    if (subtitle) text.append(el('span','date-description',subtitle));
    summary.append(text);
    if(total) summary.append(el('span','total',total));
    box.append(summary);
    return box;
  }
  function listing(list,title) {
    const wrapper=el('div','table-wrap'),table=el('table');
    table.setAttribute('aria-label',title+' · '+current);
    const head=table.createTHead().insertRow();
    for (const word of [current==='units'?'Unit':'Building','Faction / game','Roles','What it does']) {
      const cell=el('th','',word); cell.scope='col'; head.append(cell);
    }
    const body=table.createTBody();
    list.sort((a,b)=>compare(games.get(a.game).name,games.get(b.game).name)||
      compare(a.faction,b.faction)||compare(a.name,b.name));
    for (const r of list) {
      const tr=body.insertRow();
      const name=el('th','',r.name);
      name.scope='row';
      if(r.access!=='Standard') name.append(el('span','access',r.access));
      tr.append(name);
      const origin=tr.insertCell();
      origin.append(document.createTextNode(r.faction),el('span','meta',games.get(r.game).name));
      const jobs=tr.insertCell();
      for (const key of r.roles) {
        const button=el('button','role-link',label(key,current));
        button.type='button';
        button.dataset.role=key;
        button.title='Filter by '+label(key,current).toLowerCase();
        button.setAttribute('aria-pressed',String(role.value===key));
        jobs.append(button);
      }
      tr.insertCell().textContent=r.note;
    }
    wrapper.append(table);
    return wrapper;
  }
  function resultsByGame(list,auto) {
    const out=document.createDocumentFragment();
    for (const g of data.games) {
      const part=list.filter(r=>r.game===g.id);
      if(!part.length)continue;
      const box=disclosure(g.name,g.edition,count(part.length,current));
      const inner=el('div','date-content');
      inner.append(listing(part,g.name));
      box.append(inner);
      box.open=auto||game.value===g.id;
      out.append(box);
    }
    return out;
  }
  function resultsByRole(list,auto) {
    const out=document.createDocumentFragment();
    const roles=roleMap(current);
    if(role.value) {
      const info=roles[role.value];
      const box=disclosure(info.name,info.group,count(list.length,current),families[info.group][1]);
      const inner=el('div','date-content');
      inner.append(listing(list,info.name));
      box.append(inner); box.open=true; out.append(box);
      return out;
    }
    const buckets=new Map();
    for(const item of list) {
      const key=item.roles[0];
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key).push(item);
    }
    for (const family of new Set(Object.values(roles).map(r=>r.group))) {
      const keys=Object.keys(roles).filter(k=>roles[k].group===family&&buckets.has(k));
      if(!keys.length)continue;
      const total=keys.reduce((n,k)=>n+buckets.get(k).length,0);
      const [caption,path]=families[family];
      let desc=current==='buildings'&&family==='Economy and logistics'?
        'Resource collection, storage, trade, power and population':caption;
      if (!clear.hidden) desc=keys.slice(0,3).map(k=>roles[k].name).join(' · ')+(keys.length>3?' · +'+(keys.length-3):'');
      const box=disclosure(family,desc,count(total,current),path);
      const contents=el('div','date-content');
      for (const k of keys) {
        const part=buckets.get(k), info=roles[k];
        const sub=disclosure(info.name,info.description,count(part.length,current),'',true);
        sub.append(listing(part,info.name));
        sub.open=auto||buckets.size===1;
        contents.append(sub);
      }
      box.append(contents);
      box.open=auto||buckets.size===1;
      out.append(box);
    }
    return out;
  }
  function summarizeExpansion() {
    const area=byId(current);
    expand.hidden=!area.querySelector('details');
    expand.textContent=area.querySelector(':scope > details[open]')?'Collapse all':'Expand all';
  }
  function empty() {
    const box=el('div','empty');
    box.append(el('h2','','No matching '+current),el('p','','Try another keyword or clear the filters.'));
    const reset=el('button','text-action','Clear filters');
    reset.type='button';
    reset.addEventListener('click',resetFilters);
    box.append(reset);
    return box;
  }
  function render() {
    const terms=norm(search.value).split(' ').filter(Boolean);
    const list=rows(current).filter(r=>(!game.value||game.value===r.game)&&
      (!faction.value||faction.value===r.faction)&&(!role.value||r.roles.includes(role.value))&&
      terms.every(w=>wordIndex.get(r).includes(w)));
    const n=new Set(list.map(r=>r.game)).size;
    status.textContent=count(list.length,current)+(n===1?' in '+games.get(list[0].game).name:n>1?' across '+count(n,'games'):'');
    clear.hidden=!(search.value||game.value||faction.value||role.value);
    const note=byId('role-note');
    note.hidden=!role.value;
    if(role.value) {
      const info=roleMap(current)[role.value];
      note.replaceChildren(el('strong','',info.name+' '),document.createTextNode('· '+info.description+' Includes secondary roles.'));
    }
    const auto=list.length<=24&&(!clear.hidden);
    byId(current).replaceChildren(!list.length?empty():group.value==='game'?resultsByGame(list,auto):resultsByRole(list,auto));
    summarizeExpansion();
  }
  function selectView(view) {
    if(view!==current)role.value='';
    current=view;
    for (const button of switches) {
      const type=button.dataset.view;
      button.setAttribute('aria-pressed',String(type===view));
      button.querySelector('span').textContent=rows(type).length;
      byId(type).hidden=type!==view;
      if(type!==view)byId(type).replaceChildren();
    }
    setFactions();
    setRoles();
    render();
  }
  function focusFilters(control) {
    byId('guide').scrollIntoView({block:'start'});
    control.focus({preventScroll:true});
  }
  function resetFilters(){
    for(const field of [search,game,faction,role])field.value='';
    setFactions();setRoles();render();search.focus({preventScroll:true});
  }
  function showSources() {
    const sources=byId('sources');
    sources.open=true;
    sources.scrollIntoView({block:'start'});
    sources.querySelector('summary').focus({preventScroll:true});
  }
  function buildSources(){
    for(const g of data.games) {
      const stats=views.map(type=>count(rows(type).filter(r=>r.game===g.id).length,type)).join(' · ');
      const box=disclosure(g.name,g.edition,stats,'',true);
      const copy=el('div','source-copy');
      for(const [what,scope,links] of [['Units',g.scope,g.sources],['Buildings',g.buildingScope,g.buildingSources]]) {
        const p=el('p');
        p.append(el('strong','',what+' '),document.createTextNode('· '+scope));
        const row=el('div','source-links');
        for (const item of links) {
          const a=el('a','',item.title);
          a.href=item.url; a.target='_blank'; a.rel='noopener noreferrer';
          row.append(a);
        }
        copy.append(p,row);
      }
      box.append(copy);
      byId('citations').append(box);
    }
  }
  for(const button of switches)button.addEventListener('click',()=>{
    selectView(button.dataset.view);
    history.replaceState(null,'','#'+current);
  });
  for (const type of views) {
    byId(type).addEventListener('toggle',summarizeExpansion,true);
    byId(type).addEventListener('click',event=>{
      const key=event.target.closest('button[data-role]')?.dataset.role;
      if(!key)return;
      role.value=role.value===key?'':key;
      render();
      focusFilters(role);
    });
  }
  search.addEventListener('input',render);
  game.addEventListener('change',()=>{setFactions();setRoles();render()});
  faction.addEventListener('change',()=>{setRoles();render()});
  for (const field of [role,group])field.addEventListener('change',render);
  clear.addEventListener('click',resetFilters);
  expand.addEventListener('click',()=>{
    const open=!byId(current).querySelector(':scope > details[open]');
    for(const item of byId(current).querySelectorAll('details'))item.open=open;
    summarizeExpansion();
  });
  document.querySelector('.source-jump').addEventListener('click',event=>{
    event.preventDefault();showSources();
  });
  for(const a of document.querySelectorAll('a[href="#guide"]'))a.addEventListener('click',event=>{
    event.preventDefault();focusFilters(search);
  });
  const back=byId('back');
  const toggleBack=()=>{back.hidden=window.scrollY<byId('guide').offsetTop+220;};
  window.addEventListener('scroll',toggleBack,{passive:true});
  buildSources();
  selectView(current);
  toggleBack();
  if(location.hash==='#sources')showSources();
})();
