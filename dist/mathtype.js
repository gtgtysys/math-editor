// Bounded, local-only readers. Unknown records/templates fail explicitly.
import {parse,validateProject} from './engine.js';
import {fontId} from './browser-fonts.js';
export function readEquationNative(input){
 const b=new Uint8Array(input),v=new DataView(b.buffer,b.byteOffset,b.byteLength),u32=o=>v.getUint32(o,true);
 if(b.length<512||u32(0)!==0xe011cfd0||u32(4)!==0xe11ab1a1)throw Error('OLE形式の数式ではありません。');
 const size=2**v.getUint16(30,true),miniSize=2**v.getUint16(32,true);
 if(![512,4096].includes(size)||miniSize!==64||u32(72))throw Error('未対応のOLE構造です。');
 const sector=id=>{const off=(id+1)*size;if(off+size>b.length)throw Error('OLEセクターが不正です。');return b.slice(off,off+size);};
 const ints=a=>Array.from({length:a.length/4},(_,i)=>new DataView(a.buffer,a.byteOffset,a.byteLength).getUint32(i*4,true));
 const fat=[];for(let i=0;i<109;i++){const id=u32(76+i*4);if(id<0xfffffffa)fat.push(...ints(sector(id)));}
 const chain=(id,table,get)=>{const parts=[],seen=new Set();let length=0;while(id<0xfffffffa){if(seen.has(id)||id>=table.length)throw Error('OLEチェーンが不正です。');seen.add(id);const part=get(id);length+=part.length;if(length>16e6)throw Error('OLEが大きすぎます。');parts.push(part);id=table[id];}const out=new Uint8Array(length);let off=0;for(const p of parts){out.set(p,off);off+=p.length;}return out;};
 const directory=chain(u32(48),fat,sector),entries=[];
 for(let i=0;i+128<=directory.length;i+=128){const d=new DataView(directory.buffer,i,128),len=d.getUint16(64,true);if(len>=2&&len<=64)entries.push({name:new TextDecoder('utf-16le').decode(directory.slice(i,i+len-2)),type:d.getUint8(66),start:d.getUint32(116,true),length:d.getUint32(120,true)});}
 const root=entries.find(e=>e.type===5),eq=entries.find(e=>e.type===2&&e.name==='Equation Native');if(!root||!eq)throw Error('MathTypeの編集データがありません。');
 if(eq.length>=u32(56))return chain(eq.start,fat,sector).slice(0,eq.length);
 const small=chain(root.start,fat,sector),mf=ints(chain(u32(60),fat,sector));return chain(eq.start,mf,id=>small.slice(id*miniSize,(id+1)*miniSize)).slice(0,eq.length);
}

export function parseMtef(input){
 const b=new Uint8Array(input),v=new DataView(b.buffer,b.byteOffset,b.byteLength);let p=0,count=0;
 const need=n=>{if(p+n>b.length)throw Error('MathTypeデータが途中で切れています。');};
 const byte=()=>{need(1);return b[p++];},word=()=>{need(2);const n=v.getUint16(p,true);p+=2;return n;},signed=()=>{const n=word();return n>32767?n-65536:n;},uint=()=>{const n=byte();return n===255?word():n;};
 const str=()=>{const start=p;while(byte()!==0){}return new TextDecoder('shift-jis').decode(b.slice(start,p-1));};
 if(b[0]!==5){need(28);p=v.getUint16(0,true);if(p<12||p>=b.length)throw Error('MathTypeヘッダーが不正です。');}
 if(byte()!==5)throw Error('現在はMathType MTEF 5形式に対応しています。');
 byte();byte();byte();byte();const application=str();byte();
 const fonts=[null],styles=[null],colors=['#000000'],warnings=new Set();let customStyle=255;let prefs=[],fontSize=22,color=0,sizeIndex=0,explicitSize=null;
 const nudge=()=>{let x=byte(),y=byte();if(x===128&&y===128){x=signed();y=signed();}else{x-=128;y-=128;}if(x||y)warnings.add('MathTypeの位置微調整は自動組版に置き換えています。');return {x,y};};
 function dimensions(){const n=byte(),out=[];let half=0;const nib=()=>{if(!half){need(1);half=1;return b[p]>>4;}half=0;return b[p++]&15;};for(let j=0;j<n;j++){const unit=nib();let digits='';for(let k=0;k<32;k++){const d=nib();if(d===15)break;digits+=d<10?d:d===10?'.':d===11?'-':'?';if(k===31)throw Error('寸法データが不正です。');}out.push({unit,value:Number(digits)});}if(half)p++;return out;}
 function list(depth=0){if(depth>40)throw Error('MathType数式の入れ子が深すぎます。');const out=[];while(true){if(++count>10000)throw Error('MathType数式が大きすぎます。');const at=p,t=byte();if(t===0)return out;
  if(t===17){fonts.push({encoding:uint(),name:str()});continue;}
  if(t===19){str();continue;}
  if(t===8){styles[customStyle--]={font:uint(),style:byte()};continue;}
  if(t===18){byte();prefs=dimensions();dimensions();const n=byte();for(let i=0;i<n;i++){const f=uint();styles[i+1]=f?{font:f,style:byte()}:null;}if(prefs[0]?.unit===2&&prefs[0].value>0)fontSize=prefs[0].value;continue;}
  if(t===16){const opt=byte(),c=Array.from({length:opt&1?4:3},()=>word()/1000);if(c.some(x=>x<0||x>1))throw Error('色の定義が不正です。');if(opt&4)str();const rgb=opt&1?c.slice(0,3).map(x=>(1-x)*(1-c[3])):c;colors.push('#'+rgb.map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join(''));continue;}
  if(t===15){color=uint();continue;}
  if(t>=10&&t<=14){sizeIndex=t-10;explicitSize=null;continue;}
  if(t===9){const n=byte();if(n===101)explicitSize=Math.abs(signed())/32;else{sizeIndex=n===100?byte():n;const delta=(n===100?signed():byte()-128)/32;explicitSize=(prefs[sizeIndex]?.unit===2?prefs[sizeIndex].value:fontSize)+delta;}continue;}
  if([1,2,3].includes(t)){const opt=byte(),offset=opt&8?nudge():null;
   if(t===1){if(opt&4){word();warnings.add('行間指定は自動組版に置き換えています。');}if(opt&2){const n=byte();for(let j=0;j<n;j++){byte();word();}warnings.add('タブ位置は自動組版に置き換えています。');}out.push({type:'row',children:opt&1?[]:list(depth+1),offset});continue;}
   if(t===2){const face=(byte()+128)%256,code=opt&32?null:word();let position;if(opt&4)position=byte();if(opt&16)position=word();if(opt&1)throw Error('文字の装飾（ドット等）には未対応です。');if(code===null||code>=0xe000&&code<=0xf8ff&&code!==0xef02)throw Error('独自文字コードには未対応です。');out.push({type:'char',value:String.fromCharCode(code),face,color,sizeIndex,explicitSize,offset});continue;}
   const selector=byte();let variation=byte();if(variation&128)variation=(variation&127)|(byte()<<8);const options=byte(),templateColor=color;out.push({type:'template',selector,variation,options,children:list(depth+1),color:templateColor,offset});continue;
  }
  throw Error(`未対応のMathTypeレコード ${t}（位置 ${at}）です。`);
 }}
 const tree=list();return {tree,fonts,styles,colors,fontSize,prefs,warnings:[...warnings],application};
}

export async function convertMathType(input){
 const m=parseMtef(input),warnings=new Set(m.warnings),marks=[];let source='';
 const fontSize=Math.max(8,Math.min(144,m.fontSize));
 if(m.tree.filter(n=>n.type==='row'&&n.children.length).length>1)throw Error('複数行のMathType数式には未対応です。');
 const put=s=>{source+=s;if(source.length>4000)throw Error('変換後の数式が4,000文字を超えます。');};
 const emit=n=>{
  if(n.type==='row'){n.children.forEach(emit);return;}
  if(n.type==='char'){
   if(n.value==='\uef02'){put('\\,');warnings.add('MathTypeの空白は細いスペースとして再配置しています。');return;}
   const start=source.length;put(n.value==='^'||n.value==='\\'?'\\text{'+n.value+'}':/\s/u.test(n.value)?'\\,':/[{}_%#&$]/.test(n.value)?'\\'+n.value:n.value);if(!/\s/u.test(n.value))marks.push({start:start+(n.value==='^'||n.value==='\\'?6:0),node:n});return;
  }
  const slots=n.children.filter(c=>c.type==='row'),slot=i=>{if(!slots[i])throw Error('数式テンプレートの内容が不足しています。');emit(slots[i]);},start=source.length;
  if(n.selector===11&&n.variation===0){put('\\frac{');slot(0);put('}{');slot(1);put('}');}
  else if(n.selector===10&&n.variation<=1){put('\\sqrt');if(n.variation){put('[');slot(1);put(']');}put('{');slot(0);put('}');}
  else if([27,28,29].includes(n.selector)&&n.variation===0){if(n.selector!==28){put('_{');slot(0);put('}');}if(n.selector!==27){put('^{');slot(1);put('}');}}
  else if(n.selector<=5){const fences=[['\\langle ','\\rangle '],['(',')'],['\\{','\\}'],['[',']'],['|','|'],['\\Vert ','\\Vert ']][n.selector];put('\\left'+(n.variation&1?fences[0]:'.'));slot(0);put('\\right'+(n.variation&2?fences[1]:'.'));warnings.add('括弧はアプリの動的括弧で再描画しています。');}
  else if(n.selector===13&&n.variation===0){put('\\overline{');slot(0);put('}');}
  else throw Error(`MathTypeテンプレート ${n.selector}（種類 ${n.variation}）は未対応です。`);
  if(![27,28,29].includes(n.selector))marks.push({start,node:n});
 };
 m.tree.forEach(emit);const tree=parse(source),nodes=[];function visit(n){nodes.push(n);for(const v of Object.values(n))if(v&&typeof v==='object'){if(Array.isArray(v))v.flat(2).forEach(x=>x?.type&&visit(x));else if(v.type)visit(v);}}visit(tree);
 const edits={};
 for(const {start,node}of marks){const target=nodes.find(n=>n.start===start&&(node.type==='char'?n.type==='char':['frac','sqrt','delimited','accent'].includes(n.type)));if(!target)continue;
  const edit={color:m.colors[node.color]};if(!edit.color)throw Error('色定義が見つかりません。');
  if(node.type==='char'){
   const style=m.styles[node.face],font=m.fonts[style?.font];if(!font)throw Error('フォント定義が見つかりません。');
   let name=({'小塚明朝 Pro R':'KozMinPro-Regular','ＭＳ 明朝':'MS Mincho','ＭＳ Ｐ明朝':'MS PMincho','ＭＳ ゴシック':'MS Gothic','ＭＳ Ｐゴシック':'MS PGothic'})[font.name]||font.name;
   if(style.style&2&&!/italic/i.test(name)){if(/CeolRegular/i.test(name))name='CeolItalic';else warnings.add(`「${name}」の斜体指定は完全には再現できません。`);}
   if(style.style&1)warnings.add('文字ごとの太字指定は未反映です。');
   edit.font=await fontId(name);
   const pref=m.prefs[node.sizeIndex];const pt=node.explicitSize??(pref?.unit===2?pref.value:m.fontSize);
   if(!Number.isFinite(pt)||pt<2||pt>144)throw Error('対応範囲外の文字サイズです。');edit.fontSizeRatio=pt/fontSize;
  }
  edits[target.id]=edit;
 }
 const project=validateProject({app:'ceol-formula-studio',version:1,layoutVersion:2,symbolFont:'euclid',exportScale:1,bold:false,source,font:'ceol-italic',fontSize,color:m.colors[marks.find(x=>x.node.type==='char')?.node.color]||'#FFFFFF',transparent:true,background:'#003400',padding:12,edits});
 warnings.add('MathTypeの字間・行間・線の位置は、このアプリの組版で再計算します。');
 return {project,warnings:[...warnings],fonts:[...new Set(m.fonts.filter(Boolean).map(f=>f.name))]};
}

export async function readPptxEquations(input){
 const b=new Uint8Array(input),v=new DataView(b.buffer,b.byteOffset,b.byteLength),u32=o=>v.getUint32(o,true),u16=o=>v.getUint16(o,true),entries=new Map();
 if(b.length>50e6)throw Error('PPTXは50MB以下にしてください。');let end=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50){end=i;break;}if(end<0)throw Error('PPTXのZIP構造が不正です。');
 let p=u32(end+16);const count=u16(end+10);if(count>10000)throw Error('PPTXのファイル数が多すぎます。');
 for(let i=0;i<count;i++){if(p+46>b.length||u32(p)!==0x02014b50)throw Error('ZIP目録が不正です。');const n=u16(p+28),extra=u16(p+30),comment=u16(p+32);const name=new TextDecoder().decode(b.slice(p+46,p+46+n));entries.set(name,{method:u16(p+10),flags:u16(p+8),packed:u32(p+20),size:u32(p+24),offset:u32(p+42)});p+=46+n+extra+comment;}
 let total=0;
 async function read(name){const e=entries.get(name);if(!e)throw Error('PPTX内の参照先がありません。');if(e.flags&1||![0,8].includes(e.method)||e.size>8e6||(total+=e.size)>32e6)throw Error('未対応または大きすぎるPPTXデータです。');const o=e.offset;if(o+30>b.length||u32(o)!==0x04034b50)throw Error('ZIPヘッダーが不正です。');const start=o+30+u16(o+26)+u16(o+28);if(start+e.packed>b.length)throw Error('ZIPデータが途中で切れています。');let data=b.slice(start,start+e.packed);if(e.method===8){const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[];let size=0;while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>e.size){await reader.cancel();throw Error('ZIP展開サイズが不正です。');}parts.push(value);}data=new Uint8Array(size);let offset=0;for(const part of parts){data.set(part,offset);offset+=part.length;}}if(data.length!==e.size)throw Error('ZIP展開サイズが一致しません。');return data;}
 const text=async n=>new TextDecoder().decode(await read(n)),results=[];
 // Parse XML with the browser's inert XML parser; never execute embedded objects.
 const xml=s=>{const d=new DOMParser().parseFromString(s,'application/xml');if(d.querySelector('parsererror'))throw Error('PPTXのXMLが不正です。');return d;};
 const slides=[...entries.keys()].filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>Number(a.match(/(\d+)\.xml/)[1])-Number(b.match(/(\d+)\.xml/)[1]));
 for(const name of slides){const doc=xml(await text(name)),objects=Array.from(doc.getElementsByTagNameNS('*','oleObj')).filter(e=>/Equation\./.test(e.getAttribute('progId')||''));if(!objects.length)continue;const relName=name.replace('slides/','slides/_rels/')+'.rels',rels=xml(await text(relName)),seen=new Set();
  for(const object of objects){const id=object.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');if(seen.has(id))continue;seen.add(id);const rel=Array.from(rels.getElementsByTagNameNS('*','Relationship')).find(e=>e.getAttribute('Id')===id);const label=`スライド ${name.match(/(\d+)\.xml/)[1]} · 数式 ${seen.size}`;
   try{if(!rel||rel.getAttribute('TargetMode')==='External')throw Error('外部リンクの数式は読み込めません。');const target=new URL(rel.getAttribute('Target'),'https://pptx.local/'+name).pathname.slice(1);if(!target.startsWith('ppt/embeddings/'))throw Error('数式の保存場所が不正です。');results.push({label,...await convertMathType(readEquationNative(await read(target)))});}catch(e){results.push({label,error:e.message});}
  }
 }
 if(!results.length)throw Error('MathTypeの数式オブジェクトがありません。画像のみの数式はAI欄で読み取ってください。');return results;
}
