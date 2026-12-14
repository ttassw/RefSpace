import { describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { createViewportCulling, shouldRefreshViewportShell } from './viewportCulling'
const culling = createViewportCulling<Record<string, never>>({
  getNodeSize: node => ({width: node.width ?? 100, height: node.height ?? 80}),
  getNodeAbsolutePosition: (node, map) => {
    let x=node.position.x, y=node.position.y, parent=node.parentNode
    const visited = new Set([node.id])
    while(parent && !visited.has(parent)) { visited.add(parent); const n=map.get(parent); if(!n)break; x+=n.position.x;y+=n.position.y;parent=n.parentNode }
    return {x,y}
  },
})
const viewport={x:0,y:0,zoom:1}, viewportSize={width:1000,height:700}
const node=(id:string,x:number,parentNode?:string):Node<Record<string,never>>=>({id,position:{x,y:100},data:{},parentNode})
describe('bounded viewport rendering',()=>{
  it('keeps a large board bounded at rest and at zoom settling',()=>{
    const nodes=Array.from({length:534},(_,i)=>node(String(i),i*200))
    for(const zoom of [1,0.8,0.5,0.8,1]) {
      const result=culling.computeViewportCulling({nodes,viewport:{...viewport,zoom},viewportSize,buffer:culling.getInteractionRenderShellBuffer(viewportSize)})
      expect(result.visibleNodes.length).toBeLessThan(30)
    }
  })
  it('refreshes before a long pan or zoom exposes the outside of the shell',()=>{
    const nodes=Array.from({length:534},(_,i)=>node(String(i),i*200))
    const initial=culling.computeViewportCulling({nodes,viewport,viewportSize,buffer:culling.getInteractionRenderShellBuffer(viewportSize)})
    expect(shouldRefreshViewportShell(initial.rect,{x:-100,y:0,zoom:1},viewportSize)).toBe(false)
    expect(shouldRefreshViewportShell(initial.rect,{x:-3000,y:0,zoom:1},viewportSize)).toBe(true)
    expect(shouldRefreshViewportShell(initial.rect,{x:0,y:0,zoom:0.2},viewportSize)).toBe(true)
    const next=culling.computeViewportCulling({nodes,viewport:{x:-3000,y:0,zoom:1},viewportSize})
    expect(next.visibleNodeIds.has('16')).toBe(true)
    expect(next.visibleNodeIds.has('0')).toBe(false)
  })
  it('shrinks an old full-board shell when zooming back in',()=>{
    const nodes=Array.from({length:534},(_,i)=>node(String(i),i*200))
    const wide=culling.computeViewportCulling({nodes,viewport:{...viewport,zoom:0.001},viewportSize,buffer:culling.getInteractionRenderShellBuffer(viewportSize)})
    expect(shouldRefreshViewportShell(wide.rect,viewport,viewportSize)).toBe(true)
    expect(shouldRefreshViewportShell(wide.rect,{...viewport,zoom:0.0011},viewportSize)).toBe(false)
  })
  it('retains selected or edited offscreen children with their ancestor chain',()=>{
    const nodes=[node('g',30000),node('nested',200,'g'),node('editing',200,'nested'),node('near',20)]
    const result=culling.computeViewportCulling({nodes,viewport,viewportSize,forcedVisibleNodeIds:new Set(['editing'])})
    expect(result.visibleNodes.map(n=>n.id)).toEqual(['g','nested','editing','near'])
  })
  it('preserves all nodes when all are genuinely in view, and excludes collapsed hidden children',()=>{
    const nodes=Array.from({length:534},(_,i)=>node(String(i),i*200))
    nodes[1].hidden=true
    expect(culling.computeViewportCulling({nodes,viewport:{...viewport,zoom:0.001},viewportSize}).visibleNodes).toHaveLength(533)
  })
  it('terminates with cyclic malformed parent membership',()=>{
    const result=culling.computeViewportCulling({nodes:[node('a',1,'b'),node('b',1,'a')],viewport,viewportSize})
    expect(result.visibleNodes).toHaveLength(2)
  })
})
