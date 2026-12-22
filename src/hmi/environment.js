const groups={
  season:['季节',{spring:'春',summer:'夏',autumn:'秋',winter:'冬'}],
  weather:['天气',{sunny:'晴朗',cloudy:'多云',rain:'雨',mist:'薄雾',snow:'雪'}],
  theme:['时段',{day:'白昼',dusk:'黄昏',night:'入夜'}]
};
const paths={
  sunny:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  cloudy:'M6 18a4.5 4.5 0 0 1-.3-9 6.4 6.4 0 0 1 12.2 1 4 4 0 0 1 .1 8Z',
  rain:'M6 14a4 4 0 0 1 0-8 6.5 6.5 0 0 1 12 1 3.5 3.5 0 0 1 0 7ZM8 17l-1 3m6-3-2 5m7-5-1 3',
  mist:'M5 5h14M2 10h16M6 15h16M3 20h13',
  snow:'M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M4 11l3.7-1.5L7 5.6M17 18.4l-.7-3.9L20 13M4 13l3.7 1.5L7 18.4M17 5.6l-.7 3.9L20 11'
};
const icon=key=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]}"/></svg>`;

export function environmentPicker(root,{onOpen,onSelect}){
  const toggle=root.querySelector('#environmentToggle');
  const panel=root.querySelector('#environmentPanel');
  const summary=root.querySelector('.environment-summary');
  const symbol=root.querySelector('.environment-icon');
  for(const [name,[title,choices]] of Object.entries(groups)){
    const field=document.createElement('fieldset');
    field.innerHTML=`<legend>${title}</legend><div class="environment-row">`+
      Object.entries(choices).map(([key,label])=>
        `<label><input type="radio" name="${name}" value="${key}"><span>${name==='weather'?icon(key):''}${label}</span></label>`
      ).join('')+'</div>';
    panel.append(field);
  }
  function show(open){
    if(open)onOpen();
    panel.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
  }
  toggle.onclick=()=>show(panel.hidden);
  panel.onchange=({target})=>onSelect(target.name,target.value);
  root.onkeydown=event=>{
    if(event.key==='Escape'&&!panel.hidden){
      event.preventDefault();
      show(false);
      toggle.focus();
    }
  };
  function dismiss(event){
    if(!panel.hidden&&!root.contains(event.target))show(false);
  }
  document.addEventListener('pointerdown',dismiss);
  document.addEventListener('focusin',dismiss);
  return {
    enable(enabled){toggle.disabled=!enabled;if(!enabled)show(false);},
    render(values){
      for(const input of panel.querySelectorAll('input'))input.checked=values[input.name]===input.value;
      const text=Object.keys(groups).map(key=>groups[key][1][values[key]]).join(' · ');
      summary.textContent=text;
      symbol.innerHTML=icon(values.weather);
      toggle.setAttribute('aria-label','环境设置，'+text);
    }
  };
}
