// The cabinet, compiler preview and debugger have separate netlists.
// Downloads use the same public AXI pins as the CLI, even for built-in demos.
const cabinet=BFProgram.attach(chip);
let activeImage=null,cartridgeHalted=false;
function powerProgram(){
  activeImage=null;cartridgeHalted=false;chip.power();
  $('#problem').hidden=true;
}
function startCartridge(image,mode=1){
  clearKeys();onGrid=false;
  if(m[0]!==3||m[2])step(8);
  if(m[0]!==3||m[2])reset();
  resetPilot();
  if(image){cabinet.load(image);activeImage=image}
  else{cabinet.select(mode);activeImage=null;cartridgeHalted=false}
  cabinet.launch();step();last=performance.now();
}
function inspectProgram(rc){
  if(!activeImage)return false;
  const v=cabinet.cpu();
  if(rc<0){
    const message='程序已停止 · PC $'+hex(v.pc,3)+' · '+
      (v.fault?BFProgram.faults[v.fault]:rc===-1?'超过一帧的时钟预算':'视频流状态 '+rc);
    reset();
    text('#problem',message+'。已回到游戏库。');$('#problem').hidden=false;
    return true;
  }
  cartridgeHalted=!!v.halted;
  return false;
}
function configureBoot(query){
  if(query.get('cpu')==='classic')cabinet.select(0);
  if(['load','turbo'].includes(query.get('cpu'))){
    const source=query.get('cpu')==='turbo'?files['ridge.fox'].replace('BOOST_SPEED = 10','BOOST_SPEED = 12'):files['ridge.fox'];
    const image=BFProgram.image(Fox.compile(source).words);
    cabinet.load(image);activeImage=image;
  }
}
