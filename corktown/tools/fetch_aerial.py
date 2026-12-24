import requests,io,numpy as np,mercantile,rasterio
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from rasterio.warp import reproject,Resampling
from rasterio.transform import from_origin,from_bounds
from pyproj import Transformer
t=Transformer.from_crs(4326,3857,always_xy=True)
ax,ay=t.transform(-83.0833,42.3236); bx,by=t.transform(-83.0537,42.3367); P=.45; N=1024; s=requests.Session()
nx=int(np.ceil((bx-ax)/P/N)); ny=int(np.ceil((by-ay)/P/N)); ts=[(i,j) for j in range(ny) for i in range(nx)]
def g(k):
    i,j=k; q=(ax+i*N*P,by-(j+1)*N*P,ax+(i+1)*N*P,by-j*N*P)
    for n in range(4):
        try:
            r=s.get('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export',params=dict(bbox=','.join(map(str,q)),bboxSR=3857,imageSR=3857,size=f'{N},{N}',format='jpg',f='image'),timeout=40); r.raise_for_status(); return k,np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB'))
        except Exception as e: err=e
    print(k,str(err)[:120]); return k,np.zeros((N,N,3),'u1')
with ThreadPoolExecutor(6) as p: R=list(p.map(g,ts))
a=np.zeros((ny*N,nx*N,3),'u1')
for (i,j),m in R: a[j*N:(j+1)*N,i*N:(i+1)*N]=m
T=from_origin(ax,by,P,P)
CRS='+proj=tmerc +lat_0=42.33 +lon_0=-83.069 +k=1 +x_0=0 +y_0=0 +datum=NAD83 +units=m'
W,H=4096,2399; px=2390/W; o=np.zeros((3,H,W),'u1')
reproject(a.transpose(2,0,1),o,src_transform=T,src_crs='EPSG:3857',dst_transform=from_origin(-1150,720,px,1400/H),dst_crs=CRS,resampling=Resampling.cubic)
im=Image.fromarray(o.transpose(1,2,0)); im.save('work/air.png'); im.save('work/air.jpg',quality=80); im.crop((800,700,2400,1700)).save('work/aircrop.png'); print(len(ts),a.shape)
