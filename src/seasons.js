// The crop cycle is independent of precipitation. Winter can be dry,
// and the same clock time need not yield the same sun or visibility.
export const seasons = {
  spring: { sun:0xfff3df, ambient:1.04, growth:.72, turf:0xc3eaa7,
    sky:0x508bc3, horizon:0xc7d6dc, fill:0xd7eaff, bounce:0x8a8063, haze:.00054, clouds:.87,
    fields:[0xc4e983,0xb5cf78,0xc5ab83,0xa1dc8b], cover:['green','green','furrows','green'] },
  summer: { sun:0xfff2d9, ambient:1, growth:1, turf:0xcdeac9,
    sky:0x327dbe, horizon:0xb6cfe1, fill:0xd6e7ff, bounce:0x80815d, haze:.00046, clouds:1,
    fields:[0xafdc93,0xd9c886,0xb9c77e,0x97c986], cover:['green','grass','green','green'] },
  autumn: { sun:0xffe0b8, ambient:.98, growth:.38, turf:0xffd995,
    sky:0x387bb4, horizon:0xd4d8d7, fill:0xdceaff, bounce:0xa78259, haze:.00040, clouds:.69,
    fields:[0xf1cc83,0xe1b876,0xc49c79,0xd6bd8c], cover:['grass','grass','furrows','furrows'] },
  winter: { sun:0xfff3e6, ambient:.96, growth:0, turf:0xf7d6b9,
    sky:0x638cb9, horizon:0xc3d0dc, fill:0xd0dfff, bounce:0x948474, haze:.0005, clouds:.56,
    fields:[0xc8b8a6,0xc6b395,0xb8aba0,0xc6bab0], cover:['furrows','grass','furrows','grass'] }
};

export function seasonMode(value) {
  return Object.hasOwn(seasons,value) ? value : 'summer';
}

export function bindSeasonPicker(select, apply) {
  function choose(value) {
    const season=seasonMode(value);
    select.value=season;
    apply(season);
  }
  select.addEventListener('change',()=>{
    choose(select.value);
    const url=new URL(location.href);
    url.searchParams.set('season',select.value);
    history.replaceState(history.state,'',url);
  });
  choose(new URLSearchParams(location.search).get('season'));
  return choose;
}
