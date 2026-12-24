(async()=>{const k=new URLSearchParams(location.search).get('s')||'axolotl',t=new Uint8Array(await (await fetch('targets/'+k+'.bin')).arrayBuffer(),16),n=t.length/4,b=new Uint8Array(n*5);for(let i=0;i<n;i++){b.set(t.subarray(i*4,i*4+4),i*5)}
regrow.worker.terminate();regrow.touch();regrow.stage.accept(b.buffer,999);await new Promise(r=>setTimeout(r,2500));return 'model'})()
