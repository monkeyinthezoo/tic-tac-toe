"""Measure every building's roof from the lidar: ridge/eave height, gable direction, flat or pitched; sample roof colour from the aerial; detect trees."""
import json,laspy,numpy as np,shapely,math,glob,sys
from concurrent.futures import ProcessPoolExecutor
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import shape,Polygon
from PIL import Image
CRS='+proj=tmerc +lat_0=42.33 +lon_0=-83.069 +k=1 +x_0=0 +y_0=0 +datum=NAD83 +units=m'
X0,X1,Y0,Y1=-1150,1240,-680,720
def rd(f):
    l=laspy.read(f); src=l.header.parse_crs(); h=src.sub_crs_list[0] if src.is_compound else src
    v=0.3048006096 if 'foot' in str(src.axis_info[-1].unit_name).lower() else 1.0; hu='foot' in str(h.axis_info[0].unit_name).lower()
    if np.asarray(l.z).mean()>400: v=0.3048006096
    x,y=Transformer.from_crs(h,CRS,always_xy=True).transform(np.asarray(l.x),np.asarray(l.y)); z=np.asarray(l.z)*v
    m=(x>X0)&(x<X1)&(y>Y0)&(y<Y1); c=np.asarray(l.classification)
    m&=~np.isin(c,[7,18]); print(f[-10:],h.name,'zunit',v,m.sum(),flush=True)
    return np.c_[x[m],y[m],z[m],np.asarray(l.return_number)[m],np.asarray(l.number_of_returns)[m],c[m]].astype('f4')
if __name__=='__main__':
    with ProcessPoolExecutor(4) as p: P=np.concatenate(list(p.map(rd,sorted(glob.glob('wl/laz/*.laz')))))
    np.save('work/pts.npy',P); print(P.shape,{int(c):int((P[:,5]==c).sum()) for c in np.unique(P[:,5])},P[:,2].min(),P[:,2].max())
