import app from './brand/app.svg?raw';
import light from './brand/light.svg?raw';
import dark from './brand/dark.svg?raw';
import lockup from './brand/lockup.svg?raw';
import { expect, it } from 'vitest';
it('AO020 brand SVG files are local, static approved mark geometry and outlined lockup',()=>{
  for(const raw of [app,light,dark,lockup]){
    expect(raw).not.toMatch(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|url\(|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
    const doc=new DOMParser().parseFromString(raw,'image/svg+xml');
    expect(doc.querySelector('parsererror,script,foreignObject,use,image,metadata,text,[href]')).toBeNull();
    expect(doc.documentElement.localName).toBe('svg');
    expect(doc.querySelector('path')?.getAttribute('d')).toBe('M100 38 L167 151 H33 Z');
    expect([...doc.querySelectorAll('circle')].map(node=>[node.getAttribute('cx'),node.getAttribute('cy'),node.getAttribute('r')])).toEqual([['100','38','29'],['167','151','29'],['33','151','29']]);
    for(const el of doc.querySelectorAll('*')) for(const attr of el.attributes) expect(attr.name).not.toMatch(/^on|href$/i);
  }
});
