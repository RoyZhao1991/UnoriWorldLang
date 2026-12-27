"""Optional offline WorldLang authoring tool. No vendor code in the viewer."""
import argparse, hashlib, json, os, tempfile, urllib.request
from pathlib import Path
import numpy as np

REVISION = "8d61589a34a9d2edbaf29a36bf280421f3aab632"
URL = f"https://huggingface.co/google/gnm-v4/resolve/{REVISION}/v4_0/gnm_body.npz"
DIGEST = "262c7a3ff1a3b28926b3b251324a58c465eace7a8d1950c9da28f41db3556353"

def digest(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def fetch(path):
    path.parent.mkdir(parents=True,exist_ok=True)
    if path.exists():
        if digest(path)!=DIGEST: raise ValueError("Refusing to overwrite a different file")
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        temp=Path(out.name)
        try:
            with urllib.request.urlopen(URL, timeout=180) as src:
                while block:=src.read(1024**2): out.write(block)
            out.flush()
            if digest(temp)!=DIGEST: raise ValueError("GNM archive digest mismatch")
            os.replace(temp,path)
        finally:
            temp.unlink(missing_ok=True)

def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1.e-12)

def normals(v,faces):
    a,b,c=v[faces].transpose(1,0,2)
    out=np.zeros_like(v)
    dn=np.cross(b-a,c-a)
    for k in range(3): np.add.at(out,faces[:,k],dn)
    return unit(out)

def coefficients(names,values):
    ids={s:i for i,s in enumerate(names)}
    result=np.zeros(len(names),dtype=np.float32)
    for key,value in values.items():
        if key not in ids: raise ValueError(f"Unknown parameter {key}")
        if not np.isfinite(value): raise ValueError("Parameters must be finite")
        result[ids[key]]=value
    return result

class Body:
    """Evaluate GNM v4's linear identity/shape model and keep the deformers."""
    def __init__(self,model,spec):
        if digest(model)!=DIGEST: raise ValueError("Expected the pinned GNM Body 4.0 archive")
        if set(spec)-{'identity','height_m','expressions','pad_m'}: raise ValueError("Unknown identity specification field")
        with np.load(model,allow_pickle=False) as d:
            identity=coefficients(d['identity_names'],spec.get('identity',{}))
            if min(identity[:61])<=-1: raise ValueError("Bone length must remain positive")
            def fit(what):
                return d[f'template_{what}_positions']+np.tensordot(identity,d[f'{what}_identity_basis'],axes=1)
            v=fit('vertex')
            h=float(np.ptp(v[:,1]))
            scale=float(spec.get("height_m",h))/h
            if not 0<scale<10: raise ValueError("Invalid height")
            self.vertices=v*scale
            self.faces=d['triangles']
            self.groups=dict(zip(d['vertex_group_names'].tolist(),d['vertex_groups']))
            self.joints=[dict(name=name,parent=i,pivot=p) for name,i,p in zip(d['joint_names'].tolist(),d['joint_parent_indices'].tolist(),(fit('joint')*scale).tolist())]
            rig=lambda key:d['deformation_rig/'+key]
            axes=d['bone_aligned_template_joint_orientations'][:,:,2]
            self.twists=[dict(follow=a,driver=b,gain=f-int(a==b),axis=axes[a].tolist())
                         for a,b,f in zip(rig('control_joint_indices').tolist(),rig('twist_driver_indices').tolist(),rig('twist_fractions').tolist()) if b>=0]
            # A control joint can drive both its own twist-corrected skin row
            # and helpers. Its uncorrected FK transform still drives children.
            original=rig("skinning_weights").T
            self.weights=np.zeros((len(v),len(self.joints)+len(self.twists)),np.float32)
            next_row=len(self.joints)
            for i,(parent,driver) in enumerate(zip(rig("control_joint_indices"),rig("twist_driver_indices"))):
                dst=parent if driver<0 else next_row
                self.weights[:,dst]+=original[:,i]
                next_row+=int(driver>=0)
            self.uv=None
            self.charts=d['triangle_uvs']
            self.pad=float(spec.get("pad_m",scale*1.9))
            self.targets={}
            if spec.get('expressions'):
                basis=d['expression_basis']
                for name,values in spec['expressions'].items():
                    coeff=coefficients(d['expression_names'],values)
                    self.targets[name]=np.tensordot(coeff,basis,axes=1)*scale

    def pivot(self,name):
        return np.asarray(next(j['pivot'] for j in self.joints if j['name']==name))

    def save(self,path):
        v,t=self.vertices,self.faces
        nr=normals(v,t)
        # Preserve chart seams by mapping each distinct (source vertex, uv) pair.
        if self.uv is None:
            unique,inv=np.unique(np.column_stack((t.ravel(),self.charts.reshape(-1,2))),axis=0,return_inverse=True)
            source=unique[:,0].astype(int)
            uv=unique[:,1:]
            idx=inv.ravel()
        else:
            source=np.arange(len(v))
            uv=self.uv
            idx=t.ravel()
        pairs=[[] for _ in range(len(self.weights))]
        for i,j in zip(*np.nonzero(self.weights>0)):
            pairs[i].append([int(j),float(self.weights[i,j])])
        def flat(a):return a[source].ravel().tolist()
        targets=[]
        for name,delta in self.targets.items():
            count=len(delta)
            if count<len(v):delta=np.pad(delta,((0,len(v)-count),(0,0)))
            dn=normals(v+delta,t)-nr
            keep=(np.abs(delta).max(1)>1e-7)|(np.abs(dn).max(1)>1e-5)
            rows=[[int(i),*delta[j].tolist(),*dn[j].tolist()] for i,j in enumerate(source) if keep[j]]
            targets.append(dict(name=name,deltas=rows))
        rig=dict(format="wlrig-1",joints=self.joints,twists=self.twists,
                 positions=flat(v),normals=flat(nr),uv=uv.ravel().tolist(),indices=idx.tolist(),
                 weights=[pairs[j] for j in source],targets=targets,pad=self.pad,
                 notices=[Path(__file__).with_name("NOTICE").read_text(encoding="utf-8"),
                          URL+"\nSHA-256 "+DIGEST])
        Path(path).write_text(json.dumps(rig,separators=(',',':'),allow_nan=False))
        print(f"{path} | {len(source)} vertices | {len(t)} triangles | {len(self.joints)} joints + {len(self.twists)} twist | {len(targets)} shapes")
    def bindings(self,path):
        names=[j['name'] for j in self.joints]
        lines=['// Generated control indices. Bind pose and expression arrays in your project.']
        for kind,seq in [('JOINT',names),('SHAPE',list(self.targets))]:
            lines.append(f'pub const {kind}_COUNT:i32={len(seq)}')
            for index,key in enumerate(seq):
                if not key.isascii() or not key.isidentifier(): raise ValueError('Expected identifier: '+key)
                lines.append(f'pub const {kind}_{key.upper()}:i32={index}')
        Path(path).write_text('\n'.join(lines)+'\n')

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model',type=Path,required=True)
    parser.add_argument('--fetch',action='store_true',help='Download the pinned official model if absent')
    parser.add_argument('--spec',type=Path)
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    if args.fetch:fetch(args.model)
    if args.out:
        body=Body(args.model,json.loads(args.spec.read_text()) if args.spec else {})
        body.save(args.out)
        body.bindings(args.out.with_suffix('.wl'))
    elif not args.fetch:parser.error('specify --out or --fetch')
