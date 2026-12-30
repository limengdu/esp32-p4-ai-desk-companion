// Compile the display's artwork and subset fonts offline. The device consumes only RGB565.
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { deflateSync } = require("node:zlib");
const { chromium } = require("playwright");
const web = path.join(__dirname, "../web");
const labels = require("../device/zh-CN.json");
const work = require("../web/work-zh-CN.json");

async function compile() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:480,height:480},reducedMotion:"reduce"});
    await page.goto(pathToFileURL(path.join(web, "panel.css")).href);
    await page.setContent('<meta charset="utf-8"><style>' +
      fs.readFileSync(path.join(web, "styles.css"), "utf8").replace("fonts/montserrat-latin.woff2",
        "data:font/woff2;base64,"+fs.readFileSync(path.join(web,"fonts/montserrat-latin.woff2")).toString("base64")) +
      fs.readFileSync(path.join(web, "panel.css"), "utf8") +
      '.panel{transform:none}body,html{background:var(--night,#111329)}.panel .card{width:225px;height:197px}</style>' +
      '<div id="board" class="panel"></div>');
    await page.addScriptTag({path:path.join(web,"icons.js")});
    const artwork = {};
    async function render(id, width, height, html) {
      await page.evaluate(async html=>{
        document.querySelector("#board").innerHTML = html;
        await document.fonts.ready;
        await Promise.all([...document.images].map(im=>im.decode()));
      }, html);
      artwork[id] = (await page.screenshot({clip:{x:0,y:0,width,height}})).toString("base64");
    }
    const image = '<img class="mascot" src="data:image/png;base64,'+fs.readFileSync(path.join(web,"tuantuan.png")).toString("base64")+'">';
    const svg = await page.evaluate(()=>Object.fromEntries(Object.keys(glyphs).map(k=>[k,icon(k)])));
    await render("header",480,66,'<div class="top">'+image+'<h1>'+labels.title+'</h1><span class="down">'+svg.down+'</span></div>');
    for(const id of ["plain","daily","deep","cc"]) await render("bg-"+id,225,197,'<div class="card '+id+'"></div>');
    const ui = labels.panel;
    const tiles = [
      ["wifi",svg.wifi,ui.network], ["sync",svg.refresh,ui.sync],
      ["servo",'<span style="color:var(--lilac)">'+svg.aim+'</span>',ui.calibrate],
      ["light",'<div class="spectrum"></div>',ui.lights]
    ].map(([id,symbol,label])=>'<div class="tile control-'+id+'">'+symbol+
      (id==="sync"?"":'<span class="go">'+svg.right+'</span>')+'<h2>'+label+'</h2></div>').join("");
    await render("center",480,480,'<div class="sheet"><div class="settings-head"><h1>'+ui.center+'</h1>'+image+'</div><div class="tiles">'+tiles+'</div><div class="grab"></div></div>');

    await render("work-header",480,66,'<div class="top">'+image+'<h1>'+work.title+'</h1><span class="down">'+svg.down+'</span></div>');
    const locations = await page.evaluate(async ({labels,work})=>{
      const board = document.querySelector("#board");
      board.innerHTML="";
      board.style.cssText="width:2048px;height:auto;overflow:visible;background:transparent;transform:none;filter:none";
      for (const el of [document.body,document.documentElement]) el.style.setProperty("background","transparent","important");
      const digits="0123456789.,$:<>%/ -KMB";
      const latin="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz&()+#";
      const ui=labels.panel;
      const words=Object.values(ui).flat().join("")+Object.values(labels.detailUi).join("")+
        [labels.used,labels.remaining,labels.resetsAt,labels.live,labels.stale,labels.balance,labels.loading,labels.missing,labels.offline,labels.config,labels.auth,labels.wait,labels.retry,labels.empty,labels.setup,labels.authHelp,
          labels.usageWaiting,labels.sevenDays,labels.fiveHours,labels.short_cost,labels.short_requests,labels.short_cacheHitRate,labels.short_input,labels.short_output].join("");
      const taskWords = Object.values(work.operations).join("") + work.steps + work.single + work.continue + work.check;
      const fonts={
        effect:[22,620,"text","surface",ui.lightModes.join("")+ui.lightGroups.join("")+ui.cancel],
        apply:[22,640,"deep","ice",ui.lightModes.join("")+ui.applyLight+ui.lightGroups.join("")],
        name:[22,670,"text","surface",latin+ui.kiroName+ui.ccName,-.025],
        label:[17.3,520,"text","surface",latin+labels.sevenDays+labels.fiveHours,-.022],
        percent:[19,680,"text","surface","",-.022],
        group:[20,620,"soft","surface",latin,-.015],
        period:[16,490,"soft","surface",labels.sevenDays+labels.fiveHours],
        value:[19,690,"text","surface","",-.04],
        low:[19,690,"amber","surface","",-.04],
        ring:[31,700,"text","surface","",-.04],
        week:[20,620,"text","surface",ui.week],
        muted:[17,500,"soft","surface",words],
        normal:[18,520,"soft","night",words+latin],
        clock:[19,630,"text","night",""],
        balance:[40,710,"text","surface","",-.04],
        stamp:[17,550,"text","surface",""],
        total:[40,730,"deep","ice","",-.04],
        daily:[18,670,"deep","ice",""],
        dailyHead:[21,670,"deep","ice",labels.detailUi.todayTitle,-.025],
        dailyKey:[17,520,"shade","ice",words],
        error:[23,600,"text","surface",ui.failed+ui.unavailable],
        retry:[19,600,"amber","surface",ui.retry+ui.cached+ui.syncing],
        blue:[17,500,"#162c48","#94cbff",ui.connected+ui.disconnected],
        green:[17,500,"deep","ice",labels.stale+ui.syncing+ui.refreshDone+ui.refreshFailed+ui.refreshPartial+ui.disconnected],
        slider:[21,620,"#000000","#ffdda1",ui.brightness],
        volume:[21,620,"#000000","lilac",ui.volume],
        light:[21,620,"text","surface",ui.brightness+ui.volume],
        detail:[24,650,"text","night",latin+ui.center+ui.kiroName+ui.ccName+labels.detailUi.todayTitle+ui.network+ui.calibrate+ui.lights,-.02],
        more:[20,550,"lilac","night",labels.detailUi.estimate],
        range:[23,570,"text","night",labels.fiveHours+labels.sevenDays],
        note:[20,490,"soft","night",words],
        remaining:[24,680,"text","night","",-.03],
        warning:[24,680,"amber","night","",-.03],
        task:[21,580,"text","surface",taskWords,0],
        taskLarge:[24,590,"text","surface",taskWords,0],
        taskTime:[17,600,"soft","surface",""],
        taskProject:[17,520,"soft","surface",latin+"_. "+work.single],
        taskCount:[18,570,"soft","night",work.total+work.offline],
        taskRun:[18,630,"leaf","surface",work.running],
        taskWait:[18,630,"amber","#49332c",work.waiting],
        taskFail:[18,630,"#ffa3ac","#482938",work.failed],
        taskDone:[18,630,"lilac","surface",work.done+work.stopped+work.unknown]
      };
      const locations=[];
      let left=0,top=0,line=0;
      function put(name,element,width,height,advance,bg) {
        if (left+width>2048) {top+=line+2;left=0;line=0;}
        element.style.left=left+"px";
        element.style.top=top+"px";
        element.style.height=height+"px";
        element.style.lineHeight=height+"px";
        locations.push({name,left,top,width,height,advance,bg});
        left+=width+2;
        line=Math.max(line,height);
      }
      const glyphs=[];
      for (const [key,[size,weight,fg,bg,extra,tracking=-.01]] of Object.entries(fonts)) {
        for (const ch of new Set(digits+extra)) {
          const element=document.createElement("span");
          const color=fg.startsWith("#")?fg:"var(--"+fg+")";
          element.style.cssText="position:absolute;white-space:pre;font-size:"+size+"px;font-weight:"+weight+";color:"+color+";letter-spacing:"+tracking+"em";
          element.textContent=ch;
          board.append(element);
          glyphs.push({element,size,name:key+":"+ch,bg});
        }
      }
      await document.fonts.ready;
      const widths=glyphs.map(item=>item.element.getBoundingClientRect().width);
      function placeGlyphs(tasks) {
        glyphs.forEach(({element,size,name,bg},i)=>{
          if (name.startsWith("task") === tasks)
            put(name,element,Math.ceil(widths[i])+2,2*Math.ceil(size*.63),Math.round(widths[i]*100),bg);
        });
      }
      placeGlyphs(false);
      for (let i=0;i<=100;i++) {
        const arc=document.createElement("div");
        arc.style.cssText="position:absolute;width:100px";
        const color=i<=30?"var(--amber)":"var(--leaf)";
        const length=Math.max(0,294*i/100-9);
        arc.innerHTML='<svg viewBox="0 0 106 106"><circle cx="53" cy="53" r="47" fill="none" stroke="var(--track)" stroke-width="9"/>'+
          (i?'<circle cx="53" cy="53" r="47" fill="none" stroke="'+color+'" stroke-width="9" stroke-linecap="round" stroke-dasharray="'+length+' 295" transform="rotate(-82 53 53)"/>':'')+'</svg>';
        board.append(arc);
        put("arc-"+i,arc,100,100,100,"surface");
      }
      placeGlyphs(true);
      return locations;
    },{labels,work});
    const height=Math.max(...locations.map(part=>part.top+part.height));
    await page.setViewportSize({width:2048,height});
    const atlas=(await page.screenshot({omitBackground:true})).toString("base64");
    const result = await page.evaluate(async ({artwork,svg,atlas,locations})=>{
      const chunks = [];
      const entries = [];
      const board = document.querySelector("#board");
      const css = getComputedStyle(board);
      const color = v=>v[0]==="#" ? v : css.getPropertyValue("--"+v).trim();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d",{willReadFrequently:true});
      function add(name,advance,bg) {
        const w=canvas.width, h=canvas.height;
        const buf=ctx.getImageData(0,0,w,h).data;
        const data=new Uint16Array(w*h);
        const backdrop=bg ? parseInt(color(bg).slice(1),16) : 0;
        for(let i=0;i<data.length;i++) {
          const alpha=buf[i*4+3]/255;
          if(alpha<0.04){data[i]=0xf81f;continue;}
          const r=Math.round(alpha*buf[i*4]+(1-alpha)*(backdrop>>16));
          const g=Math.round(alpha*buf[i*4+1]+(1-alpha)*((backdrop>>8)&255));
          const b=Math.round(alpha*buf[i*4+2]+(1-alpha)*(backdrop&255));
          data[i]=((r&248)<<8)|((g&252)<<3)|(b>>3);
        }
        entries.push([name,w,h,advance]);
        chunks.push(new Uint8Array(data.buffer));
      }
      async function draw(id,src,bg) {
        const image = new Image();
        image.src=src;
        await image.decode();
        canvas.width=image.width;
        canvas.height=image.height;
        ctx.drawImage(image,0,0);
        add(id,canvas.width,bg);
      }
      for(const [id,url] of Object.entries(artwork)) await draw(id,"data:image/png;base64,"+url);
      for (const [key,icon,ink,bg] of [["on","speaker","#000000","lilac"],["off","silent","#f9f9ff","surface"]]) {
        const src = svg[icon].replace("<svg ", '<svg width="29" height="29" color="'+ink+'" ');
        await draw("volume-"+key, "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(src),bg);
      }
      for(const [id,markup] of Object.entries(svg)) {
        const size=({wifi:23,token:26,clock:18,refresh:21,right:20,down:19,back:28,speaker:26,silent:26,running:21,waiting:21,failed:21,done:21})[id]||29;
        const ink=({wifi:"leaf",token:"deep",clock:"soft",refresh:"amber",down:"lilac",speaker:"leaf",silent:"soft",running:"leaf",waiting:"amber",failed:"#ffa3ac",done:"lilac"})[id]||"text";
        const src=markup.replace("<svg ", '<svg width="'+size+'" height="'+size+'" color="'+color(ink)+'" ');
        await draw("i-"+id,"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(src),id==="token"?"ice":"night");
      }
      const glyphs=new Image();
      glyphs.src="data:image/png;base64,"+atlas;
      await glyphs.decode();
      for (const {name,left,top,width,height,advance,bg} of locations) {
        canvas.width=width;
        canvas.height=height;
        ctx.drawImage(glyphs,left,top,width,height,0,0,width,height);
        add(name,advance,bg);
      }
      const parts=[];
      for(const chunk of chunks)for(let i=0;i<chunk.length;i+=8192)parts.push(String.fromCharCode(...chunk.subarray(i,i+8192)));
      return {entries,raw:btoa(parts.join(""))};
    },{artwork,svg,atlas,locations});
    const raw=Buffer.from(result.raw,"base64");
    const parts = {panel:[],work:[]};
    let offset=0;
    for (const entry of result.entries) {
      const [key,width,height]=entry;
      const end=offset+width*height*2;
      const target=/^(task|work-|i-(speaker|silent|claude|running|waiting|failed|done)$)/.test(key)?"work":"panel";
      parts[target].push([entry,raw.subarray(offset,end)]);
      offset=end;
    }
    for (const [name,items] of Object.entries(parts)) {
      const entries=items.map(item=>item[0]);
      const data=Buffer.concat(items.map(item=>item[1]));
      const pack=Buffer.concat([Buffer.from(JSON.stringify(entries)+"\n"),deflateSync(data,{level:9,windowBits:12})]);
      fs.writeFileSync(path.join(__dirname,"../device/"+name+".bin"),pack);
      console.log(name,entries.length,data.length,pack.length);
    }
  } finally { await browser.close(); }
}
compile().catch(e=>{ console.error(e); process.exitCode=1; });

