"""Wardrobe and character art for Studio 17. Run with the optional GNM tool."""
import sys,json
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parents[1]/"toolkits/gnm"))
from body import Body, normals, unit
b=Body(sys.argv[1],json.loads((HERE/'identity.json').read_text()))
v=b.vertices.copy()
x,y,z=v.T
u=abs(x)
def ramp(a,l,h):
    t=np.clip((a-l)/(h-l),0,1)
    return t*t*(3-2*t)
# Relax close-fitting panels over a few rings of the original topology.
head=ramp(y,1.439,1.495)
hands=ramp(u,.477,.528)
cloth=(1-hands)*(1-head)
p=v.copy()
ring=np.vstack([b.faces[:,[0,1]],b.faces[:,[1,2]],b.faces[:,[2,0]]])
degree=np.bincount(ring[:,0],minlength=len(p))[:,None]
for k in range(12):
    s=np.zeros_like(v)
    np.add.at(s,ring[:,0],p[ring[:,1]])
    p+=cloth[:,None]*.38*(s/np.maximum(degree,1)-p)
# Pattern ease is measured from the original surface, once. Smooth
# short creases without padding the waist, shoulder or upper arms twice.
jacket=ramp(y,.955,.994)
fold=.0012*np.sin(102*y+35*u+19*z)+.0008*np.sin(60*y-42*x+25*z)
hem=np.exp(-((y-1.006)/.025)**2)
ease=(.004+.003*jacket+.002*hem+fold)*cloth*ramp(y,.06,.13)
n=normals(p,b.faces)
# Preserve inward smoothing of sharp folds, cap outward drift.
outward=np.maximum(0,((p-v)*n).sum(1))
p+=n*(ease-outward)[:,None]
p[:,1]=np.maximum(.012,p[:,1])
b.vertices=p
g=b.groups
b.uv=np.zeros((len(v),2))
b.uv[:,1]=np.maximum(g['upper_lip'],g['lower_lip'])
b.uv[g['eyes']>0,0]=1
b.uv[:,1]+=g['irises']+g['pupils']
b.uv[(g['teeth']+g['tongue']+g['gums'])>0,0]=2
# Parametric cap, swept locks, topknot and jewellery. All follow the head.
chunks=[];pi=np.pi;bind="head"
def surface(fn,nu,nv,kind,ref,flip=False):
    a,h=np.meshgrid(np.arange(nu)/nu,np.arange(nv+1)/nv)
    P=fn(a,h)
    co=np.column_stack([np.broadcast_to(c,a.shape).ravel() for c in P])
    i=np.arange(nu*nv);j=(i//nu)*nu+(i+1)%nu
    tris=np.vstack([np.stack([i,j,j+nu],1),np.stack([i,j+nu,i+nu],1)])
    if flip:tris=tris[:,::-1]
    chunks.append((co,tris,np.column_stack([a.ravel()*0+kind,ref(a,h).ravel()]),bind))
def hair(a,t):
    q=a*2*pi
    fore=np.cos(q)
    edge=1.92-.82*fore+.04*np.cos(2*q)+.16*np.sin(2*q)
    theta=.003+edge*t
    k=q+.8*(1-t)**2+.23*t
    waves=1+.013*np.sin(26*k)+.006*np.sin(63*k+.9)
    return (.0895*np.sin(q)*np.sin(theta)*waves-.010*(1-t),
       1.645+.121*np.cos(theta)*waves+.013*(1-t),
       .040+.115*fore*np.sin(theta)*waves)
surface(hair,172,36,3,lambda a,t:a*2*pi+.8*(1-t)**2+.23*t,True)
def ball(center,radii,kind,detail=0):
    def f(a,t):
        q=a*2*pi;h=.002+t*(pi-.004)
        w=1+.029*np.cos(27*q+h)*detail
        return (center[0]+radii[0]*np.sin(q)*np.sin(h)*w,center[1]+radii[1]*np.cos(h),center[2]+radii[2]*np.cos(q)*np.sin(h)*w)
    surface(f,96 if detail else 24,26 if detail else 12,kind,lambda a,t:a*2*pi+.45*t,True)
ball((-.021,1.761,-.042),(.058,.052,.051),3,1)
ball((-.018,1.746,-.038),(.046,.022,.045),5)
for sign in [-1,1]:
    ball((sign*.082,1.605,.022),(.005,.008,.006),5)
    def hoop(a,t):
        q=2*pi*a;h=2*pi*t;rad=.016+.0021*np.sin(q)
        return (sign*.083+.0021*np.cos(q),1.589+rad*np.cos(h),.022+rad*np.sin(h))
    surface(hoop,12,40,5,lambda a,t:t)
    # A small tapering side lock.
    def curl(a,t):
        q=a*2*pi
        return (sign*(.067+.012*t+.005*np.sin(6*t))+.006*(1-t)*np.cos(q),
            1.725-.147*t,.073+.029*np.sin(t*4.4)+.006*np.sin(q)*(1-t))
    surface(curl,19,33,3,lambda a,t:a*2*pi-.2*t)
# Cross sections with an intentionally flat outsole, padded tongue and heel.
for sign in [-1,1]:
    bind="left_foot" if sign>0 else "right_foot"
    def trainer(a,t):
        q=2*pi*a
        z=-.123+.297*t
        width=np.interp(t,[0,.055,.2,.52,.74,.89,.97,1],[0,.033,.044,.049,.055,.050,.032,0])
        center=sign*(.174+.032*t)
        floor=.002+.019*ramp(t,.73,1)**2
        top=np.interp(t,[0,.08,.24,.38,.54,.81,.97,1],[.055,.106,.122,.119,.087,.067,.054,.042])
        h=(floor+top)*.5; r=(top-floor)*.5
        co=np.cos(q);si=np.sin(q)
        return (center+width*np.sign(co)*abs(co)**.61,h+r*np.sign(si)*abs(si)**.58,z)
    surface(trainer,52,47,6,lambda a,t:t)
parts=[p];faces=[b.faces];uv=[b.uv];m=len(p)
b.weights=np.pad(b.weights,((0,sum(len(item[0]) for item in chunks)),(0,0)))
for pos,tri,attrs,bone in chunks:
    b.weights[m:m+len(pos),[j['name'] for j in b.joints].index(bone)]=1
    parts.append(pos);faces.append(tri+m);uv.append(attrs);m+=len(pos)


b.vertices=np.vstack(parts)
b.faces=np.vstack(faces)
b.uv=np.vstack(uv)
b.save(HERE/'performer.wlrig')
b.bindings(HERE/'controls.wl')
