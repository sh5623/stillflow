const fs = require('node:fs')
const path = require('node:path')
const {chromium} = require(require.resolve('@playwright/test',{paths:[path.resolve(__dirname,'../../web')]}))
const art = fs.readFileSync(path.resolve(__dirname,'../../web/src/stillflow/assets/Grove-Board.svg'),'utf8')
;(async()=>{
 const browser = await chromium.launch()
 try{
 const p=await browser.newPage({offline:true})
 for(const px of [16,32,128,256,512]) for (const ratio of [1,2]){
 const n=px*ratio
 await p.setViewportSize({width:n,height:n})
 await p.setContent('<body style="margin:0;display:grid;place-items:center;height:100vh"><style>svg{width:84%;height:auto;filter:drop-shadow(0 2vh 2vh #092c1628)}</style>'+art)
 await p.screenshot({path:path.join(process.argv[2], 'icon_'+px+'x'+px+(ratio===1?'':'@2x')+'.png'),omitBackground:true})
 }
 }finally{await browser.close()}
})()
