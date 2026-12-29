import assert from 'node:assert/strict'
import test from 'node:test'
import {analyze,topology} from './score.mjs'

function ink(...rows){
  const width=rows[0].length,height=rows.length,rgba=new Uint8Array(width*height*4)
  for(const [y,row] of rows.entries()){
    assert.equal(row.length,width)
    for(const [x,pixel] of [...row].entries())rgba[4*(y*width+x)]={'.':0,'#':255,'+':128,'-':64}[pixel]
  }
  return {width,height,rgba}
}

test('unchanged counters remain distinct from partial and fully blank defects',()=>{
  const ref=ink('.........','.#######.','.#######.','.###.###.','.#######.','.#######.','.........')
  const sample=ink('.........','.#######.','.#-.##+#.','.###.###.','.#####-#.','.#######.','.........')
  const m=topology(sample,ref)
  assert.equal(m.counters,1)
  assert.equal(m.missingCounters,0)
  assert.equal(m.extra,2)
  assert.equal(m.extraArea,3)
  assert.equal(m.extraFull,1)
  assert.equal(m.extraWithZero,1)
  assert.equal(m.pieces,1)
})

test('a missing real counter cannot hide a different defect of the same size',()=>{
  const a=ink('.......','.#####.','.#.###.','.#####.','.......')
  const b=ink('.......','.#####.','.###.#.','.#####.','.......')
  const m=topology(a,b)
  assert.equal(m.missingCounters,1)
  assert.equal(m.extra,1)
  assert.equal(m.extraFull,1)
  assert.equal(analyze(a).holes,analyze(b).holes)
})

test('diagonally touching foreground and background entrances have dual connectivity',()=>{
  const a=ink('.....','..+..','.+.+.','..+..','.....')
  const b=ink('.....','..-..','.+.+.','..+..','.....')
  assert.deepEqual(analyze(a).pieces,[4])
  assert.equal(analyze(a).holes,1)
  assert.equal(analyze(b).holes,0)
})
