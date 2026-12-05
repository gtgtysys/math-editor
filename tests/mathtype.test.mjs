import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMtef,convertMathType,readEquationNative,readPptxEquations} from '../dist/mathtype.js';
import {parse,layout,validateProject} from '../dist/engine.js';
import {testFont} from './test-font.mjs';
const string=s=>[...Buffer.from(s),0],word=n=>[n&255,n>>8&255];
const char=c=>[2,0,129,...word(c.codePointAt(0))];
const row=items=>[1,0,...items,0];
const template=(selector,items)=>[3,0,selector,0,0,...items,0];
const sample=items=>Uint8Array.from([5,1,0,6,6,...string('DSMT6'),0,17,5,...string('CeolRegular'),8,1,0,...row(items),0]);
// Style 1 is usually defined in preferences; these fixtures use a custom style.
const custom=c=>[2,0,127,...word(c.codePointAt(0))];
test('MathType converts fractions, scripts and radicals into editable syntax',async()=>{
 const bytes=sample([...custom('x'),...template(28,[...row([]),...row(custom('2'))]),...custom('='),...template(11,[...row(custom('a')),...row(template(10,[...row(custom('b')),...row([])]))])]);
 const {project}=await convertMathType(bytes);assert.equal(project.source,'x^{2}=\\frac{a}{\\sqrt{b}}');assert.equal(Object.values(project.edits).filter(e=>e.font).length,5);assert.ok(Object.values(project.edits).filter(e=>e.font).every(e=>e.font==='ceol'));assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))),project);
});
test('MathType preserves explicit character size and RGB color',async()=>{
 const bytes=sample([16,4,...word(0),...word(1000),...word(0),...string('Green'),15,1,9,101,...word(22*32),...custom('x')]);
 const {project}=await convertMathType(bytes),edit=Object.values(project.edits)[0];assert.equal(edit.color,'#00ff00');assert.equal(edit.fontSizeRatio*project.fontSize,22);
 const font=testFont('Ceol-Regular.ttf'),tree=parse(project.source);
 const a=layout(tree,40,()=>font,project.edits),b=layout(tree,80,()=>font,project.edits);
 assert.equal(b.items[0].w,2*a.items[0].w);
 assert.throws(()=>validateProject({...project,edits:{n0:{fontSizeRatio:Infinity}}}));
});
test('unknown records, private characters and truncation cannot silently change equations',async()=>{
 assert.throws(()=>parseMtef(sample([99])),/未対応/);assert.throws(()=>parseMtef(sample(custom('\ue000'))),/独自文字/);
 const bytes=sample(custom('x'));for(let i=0;i<bytes.length;i++)assert.throws(()=>parseMtef(bytes.slice(0,i)));
 await assert.rejects(()=>convertMathType(sample(template(37,row(custom('x'))))),/未対応/);
 assert.throws(()=>readEquationNative(new Uint8Array(512)),/OLE/);
 await assert.rejects(()=>readPptxEquations(new Uint8Array(30)),/ZIP/);
});
