# Builds fonts/tulip-narrow-*.woff2: Miriam Libre (SIL Open Font License) made narrow, to stand in for Tulip's brand font.
# The brand font is Mikhmoret by AlefAlefAlef. Tulip needs a web licence for it. When the files arrive, replace the two @font-face rules.
# Run: python tools/build_font.py MiriamLibre[wght].ttf   (needs: pip install fonttools brotli)
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont as inst
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
def fat(x,s,d):
    # narrow the glyph, then give the vertical strokes their weight back
    P=list(x.coordinates); out=[]; a=0
    for e in x.endPtsOfContours:
        C=[(px*s,py) for px,py in P[a:e+1]]; n=len(C)
        for i in range(n):
            vx=0
            for p,q in((C[i-1],C[i]),(C[i],C[(i+1)%n])):
                dx,dy=q[0]-p[0],q[1]-p[1]; L=(dx*dx+dy*dy)**.5
                if L: vx+=-dy/L
            out.append((round(C[i][0]+d*max(-1,min(1,vx))),C[i][1]))
        a=e+1
    return out
def make(w,s,name,style,cls,out,track=0,d=0):
    f=inst(TTFont(sys.argv[1]),{'wght':w}); g=f['glyf']
    for n in f.getGlyphOrder():
        x=g[n]
        if x.isComposite():
            for c in x.components: c.x=round(c.x*s)
        elif x.numberOfContours>0:
            x.coordinates=GlyphCoordinates(fat(x,s,d)); x.program.fromBytecode(b'') if hasattr(x,'program') else None
    for n in f.getGlyphOrder():
        x=g[n]; x.recalcBounds(g); a,l=f['hmtx'][n]; f['hmtx'][n]=((round(a*s)+track) if a else 0, getattr(x,'xMin',0) or 0)
    def sc(o,seen=set()):
        # scale x values in GPOS
        if id(o) in seen or o is None: return
        seen.add(id(o))
        if isinstance(o,(list,tuple)): [sc(i) for i in o]; return
        if hasattr(o,'__dict__'):
            for k,v in list(o.__dict__.items()):
                if k in('XAdvance','XPlacement','XCoordinate') and isinstance(v,int): setattr(o,k,round(v*s))
                else: sc(v)
    for l in f['GPOS'].table.LookupList.Lookup:
        for st in l.SubTable: sc(st)
    for t in('prep','fpgm','cvt ','HVAR','STAT','gasp'):
        if t in f: del f[t]
    f['OS/2'].usWeightClass=cls; f['OS/2'].xAvgCharWidth=round(f['OS/2'].xAvgCharWidth*s)
    nm=f['name']
    for r in list(nm.names):
        if r.nameID in(1,3,4,6,16,17,25): nm.removeNames(nameID=r.nameID)
    for i,v in((1,name),(2,style),(3,f'{name} {style} 1.0'),(4,f'{name} {style}'),(6,name.replace(" ","")+'-'+style)): nm.setName(v,i,3,1,0x409)
    f.flavor='woff2'; f.save(out+'.woff2')
make(400,.72,'Tulip Narrow','Regular',400,'fonts/tulip-narrow-regular',18,11)
make(600,.71,'Tulip Narrow','Bold',700,'fonts/tulip-narrow-bold',12,17)
