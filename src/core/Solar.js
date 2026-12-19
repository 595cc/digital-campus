// NOAA's fractional-year approximation. Date and minutes refer to China Standard Time.
// Return a normalized vector in the campus basis: +X east, +Y up, +Z south.
export function sunPosition(date, minutes, lat, lon) {
  const [year,month,day]=date.split('-').map(Number);
  const start=Date.UTC(year,0,1);
  const ordinal=(Date.UTC(year,month-1,day)-start)/86400000;
  const days=(Date.UTC(year+1,0,1)-start)/86400000;
  const a=2*Math.PI/days*(ordinal+(minutes-720)/1440);
  const {sin,cos,PI}=Math;
  const correction=229.18*(.000075+.001868*cos(a)-.032077*sin(a)-.014615*cos(2*a)-.040849*sin(2*a));
  const dec=.006918-.399912*cos(a)+.070257*sin(a)-.006758*cos(2*a)+.000907*sin(2*a)
    -.002697*cos(3*a)+.00148*sin(3*a);
  const phi=lat*PI/180;
  const ha=((minutes+correction+4*lon-480)/4-180)*PI/180;
  const x=-cos(dec)*sin(ha);
  const y=sin(phi)*sin(dec)+cos(phi)*cos(dec)*cos(ha);
  const z=sin(phi)*cos(dec)*cos(ha)-cos(phi)*sin(dec);
  return {vector:[x,y,z],elevation:Math.asin(y)*180/PI,azimuth:(Math.atan2(x,-z)*180/PI+360)%360};
}

export function chinaClock(now=Date.now()) {
  const date=new Date(now+8*3600000);
  return {date:date.toISOString().slice(0,10),minutes:date.getUTCHours()*60+date.getUTCMinutes()};
}
