import json,numpy as np,shapely,math
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import shape,Polygon
from PIL import Image
CRS='+proj=tmerc +lat_0=42.33 +lon_0=-83.069 +k=1 +x_0=0 +y_0=0 +datum=NAD83 +units=m'
X0,X1,Y0,Y1=-1150,1240,-680,720
P=np.load('work/pts.npy'); dem=np.load('work/dem.npy'); H,W=dem.shape
gz=dem[np.clip(((Y1-P[:,1])/2).astype(int),0,H-1),np.clip(((P[:,0]-X0)/2).astype(int),0,W-1)]; hag=P[:,2]-gz
o=np.lexsort((np.floor(P[:,0]/10),)); cell=np.floor((P[:,0]-X0)/10).astype(int)*1000+np.floor((P[:,1]-Y0)/10).astype(int); o=np.argsort(cell,kind='stable'); P=P[o];hag=hag[o];cell=cell[o]
u,st=np.unique(cell,return_index=True); en=np.r_[st[1:],len(cell)]; idx={int(a):(b,c) for a,b,c in zip(u,st,en)}
t=Transformer.from_crs(4326,CRS,always_xy=True)
air=np.asarray(Image.open('work/air.png')); K=4096/2390
out={}; stat=dict(gable=0,flat=0,hip=0,few=0,gone=0)
for f in json.load(open('ov/building.geojson'))['features']:
    g=shapely.transform(shape(f['geometry']),lambda a:np.c_[t.transform(a[:,0],a[:,1])]); g=g if g.geom_type=='Polygon' else g.geoms[0]
    x0,y0,x1,y1=g.bounds
    if x0<X0 or x1>X1 or y0<Y0 or y1>Y1 or g.area<9: continue
    I=[np.arange(*idx[k]) for i in range(int((x0-X0)//10),int((x1-X0)//10)+1) for j in range(int((y0-Y0)//10),int((y1-Y0)//10)+1) if (k:=i*1000+j) in idx]
    if not I: continue
    I=np.concatenate(I); q=P[I]; h=hag[I]; gi=g.buffer(-.35) if g.area>30 else g
    m=shapely.contains_xy(gi,q[:,0],q[:,1]); q=q[m]; h=h[m]; r={}
    # colour of the roof
    c=g.centroid; yy,xx=np.mgrid[int((Y1-y1)*K):int((Y1-y0)*K)+1,int((x0-X0)*K):int((x1-X0)*K)+1]; mm=shapely.contains_xy(g.buffer(-.7) if g.area>40 else g,X0+(xx+.5)/K,Y1-(yy+.5)/K); px=air[np.clip(yy[mm],0,air.shape[0]-1),np.clip(xx[mm],0,4095)].astype(float)
    if len(px)>3:
        green=px[:,1]>px[:,0]*1.06; b=px[~green] if (~green).sum()>3 else px; L=b.sum(1); b=b[L>=np.percentile(L,35)]; r['rc']=[int(v) for v in np.median(b,0)]; r['green']=round(float(green.mean()),2)
    top=h[(q[:,4]==1)|(q[:,3]==1)] if len(q) else h
    if len(q)<12: stat['few']+=1; out[f['properties']['id']]=r; continue
    hi=h>2.0; r['cover']=round(float(hi.mean()),2)
    if hi.mean()<.45: stat['gone']+=1; out[f['properties']['id']]=r; continue      # not standing when scanned
    single=(q[:,4]==1)&hi; Q,z=(q[single],h[single]) if single.sum()>15 else (q[hi],h[hi])
    r['h']=round(float(np.percentile(z,96)),2); r['med']=round(float(np.median(z)),2)
    R=np.array(g.minimum_rotated_rectangle.exterior.coords)[:4]; a=R[1]-R[0]; b=R[2]-R[1]
    if np.hypot(*a)<np.hypot(*b): a,b=b,a
    la,lb=np.hypot(*a),np.hypot(*b); a/=la;b/=lb; m0=R.mean(0); d=Q[:,:2]-m0; s=np.abs(d@a)/(la/2); w=np.abs(d@b)/(lb/2)
    def fit(v):                      # robust z = e + k*(1-v)
        A=np.c_[np.ones(len(v)),1-v]; k=np.ones(len(v),bool)
        for _ in range(4): 
            x,*_=np.linalg.lstsq(A[k],z[k],rcond=None); e=np.abs(A@x-z); k=e<max(.35,np.median(e)*2.5)
            if k.sum()<8: break
        return x,np.median(np.abs(A@x-z))
    f0=np.median(np.abs(z-np.median(z))); (e1,k1),r1=fit(w); (e2,k2),r2=fit(s); best=min((r1,0,e1,k1,lb),(r2,1,e2,k2,la))
    r.update(f0=round(float(f0),2),res=round(float(best[0]),2))
    slope=best[3]/(best[4]/2)
    if best[3]>.9 and slope>.17 and best[0]<f0*.85 and best[0]<1.1: r.update(roof='gable',along=best[1],eave=round(float(best[2]),2),rise=round(float(best[3]),2)); stat['gable']+=1
    elif f0<.35: r['roof']='flat'; stat['flat']+=1
    else: r['roof']='complex'; stat['hip']+=1
    out[f['properties']['id']]=r
print(stat,len(out)); json.dump(out,open('work/meas.json','w'))
nm={f['properties']['id']:(f['properties'].get('names') or {}).get('primary') for f in json.load(open('ov/building.geojson'))['features']}; oh={f['properties']['id']:f['properties'].get('height') for f in json.load(open('ov/building.geojson'))['features']}
for i,r in out.items():
    if nm[i] in('Michigan Central Station','Most Holy Trinity Church','Slows Bar BQ','CPA Building','Roosevelt Warehouse','The Corner','The Godfrey Detroit','Roosevelt Hotel','Dime Savings Bldg',"St. Peter's Episcopal Church",'R Campau Bldg'): print(nm[i],oh[i],r)
# canopy: vegetation = multi-return or class 3-5 above 2.4 m, outside footprints
nx,ny=X1-X0,Y1-Y0; ch=np.zeros((ny,nx),'f4'); bl=shapely.unary_union([ (lambda g:g.buffer(.8))(shapely.transform(shape(f['geometry']),lambda a:np.c_[t.transform(a[:,0],a[:,1])])) for f in json.load(open('ov/building.geojson'))['features']])
v=(hag>2.4)&(hag<32)&((P[:,4]>1)|np.isin(P[:,5],[3,4,5])); ii=np.clip((Y1-P[v,1]).astype(int),0,ny-1); jj=np.clip((P[v,0]-X0).astype(int),0,nx-1); np.maximum.at(ch,(ii,jj),hag[v]); cnt=np.zeros_like(ch); np.add.at(cnt,(ii,jj),1)
yy,xx=np.mgrid[0:ny,0:nx]; shapely.prepare(bl); ib=shapely.contains_xy(bl,X0+xx+.5,Y1-yy-.5)
fill=ndimage.uniform_filter((cnt>0).astype(float),5); ch[(fill<.35)|ib]=0; ch=ndimage.median_filter(np.maximum(ch,ndimage.grey_closing(ch,3)*(fill>.5)*~ib),3)
g=np.asarray(Image.fromarray(air).resize((nx,ny),Image.BOX)).astype(float); ex=ndimage.uniform_filter(g[...,1]-np.maximum(g[...,0],g[...,2]),5)
print('veg cells',(ch>2.4).mean(),'still green in aerial',(ex[ch>2.4]>2).mean()); ch[ex<=0]=0; np.save('work/canopy_lidar.npy',ch.astype('f4')); print('after',(ch>2.4).mean())
Image.fromarray((np.clip(ch/20,0,1)*255).astype('u1')).save('work/canopy2.png')
