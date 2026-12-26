// Smoke test for index.html with a mock backend and a fictional student. Never contacts the real Apps Script.
const {chromium}=require('playwright'), fs=require('fs'), os=require('os'), path=require('path'), {execFileSync}=require('child_process');
const root=path.resolve(__dirname,'../../..'), out=fs.mkdtempSync(path.join(os.tmpdir(),'verify-'));
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
let failed=0; const check=(n,ok,x='')=>{ if(!ok)failed++; console.log(ok?'PASS':'FAIL',n,x); };
(async()=>{
  // The page loads KaTeX from a CDN; serve the same version from npm so this also works where the CDN is blocked.
  const ver=(html.match(/KaTeX\/([\d.]+)\//)||[])[1];
  execFileSync('npm',['pack','katex@'+ver,'--silent'],{cwd:out}); execFileSync('tar',['xzf',`katex-${ver}.tgz`],{cwd:out});
  const browser=await chromium.launch();
  try{
    const ctx=await browser.newContext({viewport:{width:390,height:844}}), p=await ctx.newPage(); p.setDefaultTimeout(10000);
    const errs=[], att=[], imgCalls=[], pub=[]; let Q=[];
    const PIC='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300"><rect width="900" height="300" fill="#ccc"/></svg>');
    p.on('pageerror',e=>errs.push(e.message)); p.on('dialog',d=>d.accept());
    await ctx.route('**/*',r=>{
      if(r.request().url().includes('/images/')) pub.push(r.request().url());
      const u=new URL(r.request().url()), k=u.pathname.split(`/KaTeX/${ver}/`)[1];
      if(k) return r.fulfill({path:path.join(out,'package/dist',k),headers:{'access-control-allow-origin':'*'}});
      if(u.hostname==='script.google.com'){
        const d=JSON.parse(r.request().postData()); let o={ok:true};
        if(d.action==='login') o={token:'mock',student:{id:'test001',name:'測試學生',cls:'TEST',role:'student'}};
        if(d.action==='bootstrap') o={imgv:1,questions:Q,attempts:att};
        if(d.action==='images'){ imgCalls.push(d.qids); o=imgCalls.length===1?{error:'test failure'}:{images:Object.fromEntries(d.qids.map(id=>[id,PIC]))}; }   // the first request fails on purpose
        if(d.action==='hwList') o={assignments:[]};
        if(d.action==='answer') att.push({qid:d.qid,chosen:d.chosen,correct:d.correct,ts:Date.now()});
        if(d.action==='answers') d.items.forEach(i=>att.push({...i,correct:Q.find(q=>q.id===i.qid).answer===i.chosen,ts:Date.now()}));
        return r.fulfill({json:o,headers:{'access-control-allow-origin':'*'}});
      }
      if(u.hostname!=='site.test') return r.abort();
      const f=path.join(root,decodeURIComponent(u.pathname));
      if(u.pathname==='/') return r.fulfill({contentType:'text/html',body:html});
      return fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404});
    });
    const page=async n=>{ const w=await p.evaluate(()=>document.documentElement.scrollWidth); await p.screenshot({path:path.join(out,n+'.png')}); check(`手機版冇橫向捲動：${n}`,w<=390,w+'px'); };
    const right=()=>p.evaluate(()=>S.quiz.list[S.quiz.i].answer), wrong=async()=>(await right())==='A'?'B':'A';
    const score=()=>p.locator('.tile.ok b').first().innerText();

    await p.goto('http://site.test/'); Q=await p.evaluate(()=>SAMPLE);
    Q.forEach(q=>q.image=q.id+'.png');   // the demo questions have no pictures; the mock backend sends a wide test picture for each
    await page('login');
    await p.fill('#sid','test001'); await p.fill('#spw','not-a-real-password'); await p.click('#go'); await p.waitForSelector('#start'); await page('home');

    // Exercise: 5 questions, 3 right and 2 wrong
    await p.click('[data-n="5"]'); await p.click('#start');
    await p.waitForSelector('img.qimg'); check('圖片載入失敗後會自動再試',imgCalls.length>1);
    for(let i=0;i<5;i++){ await p.click(`[data-opt=${i<3?await right():await wrong()}]`); if(!i){ await page('exercise'); const im=await p.locator('.qimg').evaluate(async e=>{await e.decode(); return e.getBoundingClientRect().width}); check('題目圖片顯示正常',im>0&&im<=390,im+'px'); } await p.click('#next'); }
    check('Exercise 分數 3/5',(await score()).replace(/\s/g,'')==='3/5',await score()); await page('exercise-result');

    // Quiz: 5 questions, 2 right, 2 wrong, 1 unanswered
    await p.click('#home'); await p.click('[data-mode=quiz]'); await p.click('#start');
    for(let i=0;i<5;i++){ if(i<4)await p.click(`[data-opt=${i<2?await right():await wrong()}]`); if(i<4)await p.click('#nextT'); }
    await page('quiz'); await p.click('#submit'); await p.click('#yes');
    check('Quiz 分數 2/5（1 題未作答）',(await score()).replace(/\s/g,'')==='2/5',await score()); await page('quiz-result');
    await p.waitForTimeout(500);
    check('後台收到 10 次作答、5 次正確',att.length===10&&att.filter(a=>a.correct).length===5,`${att.length} / ${att.filter(a=>a.correct).length}`);

    // Every question: render all text with KaTeX and look for errors or raw LaTeX
    const bad=await p.evaluate(()=>S.Q.filter(q=>{
      const e=document.createElement('div');
      e.innerHTML=[q.q,...q.opts,...['exp','simple','wrong','sim'].flatMap(k=>[q[k+'_en'],q[k+'_zh']])].map(x=>`<div>${rich(x)}</div>`).join('');
      typeset(e); if(e.querySelector('.katex-error'))return true;
      e.querySelectorAll('.katex').forEach(x=>x.remove()); return /\$(?!\d)|\\[a-z]+/i.test(e.textContent);   // $ before a digit is money, e.g. $46 000
    }).map(q=>q.id));
    check(`數學符號（${Q.length} 題示範題）`,!bad.length,bad.join(', '));
    // Every question page at phone width: nothing may push the page or an option sideways
    const wide=await p.evaluate(()=>{ const o=[]; for(const q of S.Q){ const w=q.answer==='A'?'B':'A'; S.quiz={mode:'ex',list:[q],i:0,res:[false],pick:w}; S.view='quiz'; render(true);
      if(document.documentElement.scrollWidth>innerWidth||[...document.querySelectorAll('.opt .t')].some(e=>e.scrollWidth>e.clientWidth+1))o.push(q.id); } return o; });
    check('每題手機版冇超出畫面',!wide.length,wide.join(', '));
    console.log('未測試：真實題目圖片（題庫喺後台，要用測試帳號登入睇）');
    check('圖片登入後先由後台攞，冇用公開資料夾',imgCalls.length>1&&!pub.length&&imgCalls.every(q=>q.length<=10&&q.length===new Set(q).size),`${imgCalls.length} 次`);
    check('冇 JavaScript 錯誤',!errs.length,errs.join(' | '));
  } finally { await browser.close(); }
  console.log(`\n${failed?failed+' 項失敗':'全部通過'}。截圖：${out}`); process.exitCode=failed?1:0;
})().catch(e=>{ console.error('FAIL 測試中斷：',e.message); process.exit(1); });
