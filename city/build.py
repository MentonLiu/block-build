"""Deterministic Tidebay city. Coordinates are (X, Z, Y), inclusive boxes, Y=0 at street level."""
from pathlib import Path
import json, math, random, subprocess
import numpy as np

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'out'/'tidebay'
OUT.mkdir(exist_ok=True,parents=True)
N=2048
rng=random.Random(46612)
V=np.zeros((N,N,176),dtype='u1') # Z, X, Y; array index 0 is world y=48
ids={}
def material(block):
    return ids.setdefault(block,len(ids))
air,rock,bed,sea,dirt,grass,sand,asphalt,paint,curb,steel,lamp,mark,leaf,bark,brick,glass,white,copper,dark,black,red,teal,gold,stone,aqua,sky,green,pink,wood,iron,orange,blue,moss,quartz,light,slate = map(material,
    "air stone bedrock water dirt grass_block sand gray_concrete white_concrete polished_andesite stone_bricks sea_lantern yellow_concrete azalea_leaves oak_log brick_block glass quartz_block oxidized_cut_copper deepslate_tiles black_concrete red_concrete cyan_concrete gold_block sandstone cyan_stained_glass light_blue_stained_glass green_concrete cherry_leaves spruce_planks iron_block orange_concrete blue_concrete moss_block white_terracotta glowstone deepslate_bricks".split())
stats=dict(buildings=0,trees=0,bridges=0,parks=0)
def box(x,z,y,X,Z,Y,m):
    assert 0<=x<=X<N and 0<=z<=Z<N and -16<=y<=Y<160,(x,z,y,X,Z,Y)
    V[z:Z+1,x:X+1,16+y:17+Y]=m
def dot(x,z,y,m):
    V[z,x,y+16]=m
def ring(x,z,y,X,Z,Y,m):
    box(x,z,y,X,z,Y,m);box(x,Z,y,X,Z,Y,m)
    box(x,z,y,x,Z,Y,m);box(X,z,y,X,Z,Y,m)
def polygon(points):
    mask=np.zeros((N,N),bool)
    for z in range(min(p[1] for p in points),max(p[1] for p in points)):
        cuts=sorted(round(x+(z-y)*(u-x)/(v-y)) for (x,y),(u,v) in zip(points,points[1:]+points[:1]) if min(y,v)<=z<max(y,v))
        for a,b in zip(cuts[::2],cuts[1::2]):mask[z,a:b]=True
    return mask

# Five independently drawn coasts. Straight quays face the shipping channel.
coasts=[
[(48,170),(192,79),(441,121),(573,233),(599,510),(684,676),(584,834),(634,988),(573,1211),(649,1393),(575,1657),(459,1794),(294,1780),(121,1610),(68,1430),(100,1200),(32,1047),(84,791)],
[(670,729),(825,605),(1100,527),(1222,544),(1353,673),(1332,825),(1426,973),(1340,1180),(1409,1357),(1303,1510),(997,1553),(863,1466),(712,1463),(671,1358),(755,1110),(685,1004)],
[(1486,563),(1635,444),(1814,525),(1923,702),(1935,949),(1869,1078),(1900,1260),(1860,1462),(1966,1619),(1882,1849),(1753,1940),(1512,1882),(1419,1661),(1500,1421),(1448,1123),(1514,1014),(1428,819)],
[(653,267),(831,113),(1056,149),(1307,43),(1540,108),(1690,258),(1548,389),(1310,455),(1094,400),(876,505),(758,480)],
[(678,1707),(834,1602),(965,1647),(1136,1604),(1314,1639),(1373,1837),(1218,1964),(907,1937),(712,1872)]]
land=np.zeros((N,N),bool)
for poly in coasts:land |= polygon(poly)
land[165:771,111:521]=True
land[797:1400,1610:1855]=True
for z in range(840,1390,115):
    land[z:z+55,1810:1996]=True
    land[z+55:z+115,1810:]=False
# Canal across the south of the business district.
land[1360:1400,694:1408]=False
V[:,:,:1]=bed; V[:,:,1:7]=rock;V[:,:,7]=sand;V[:,:,8:14]=sea
V[land,7:14]=rock;V[land,14:16]=dirt;V[land,16]=grass
shore=land&~(np.roll(land,1,0)&np.roll(land,-1,0)&np.roll(land,1,1)&np.roll(land,-1,1))
V[shore,12:17]=steel
road=np.zeros((N,N),bool)
def tree(x,z,y=1,small=False):
    h=rng.choice([4,5,6]) if not small else 4
    r=2 if small else rng.choice([2,3])
    box(x,z,y,x,z,y+h,bark)
    m=pink if rng.random()<.085 else leaf
    box(x-r,z-r,y+h-1,x+r,z+r,y+h+1,m)
    box(x-r+1,z-r+1,y+h+2,x+r-1,z+r-1,y+h+2,m)
    stats['trees']+=1

# Arterials occupy 19 blocks. Local streets occupy 13.
lines=list(range(64,2020,80))
def reserved(x,z):
    return (x<535 and z<803) or (x>1650 and 760<z<1450) or (z<500 and x>635) or (910<x<1140 and 1640<z<1820)
def street(x,z,vertical,wide):
    def rect(a,b,c,d,m):
        if vertical: box(x+a,z+b,0,x+c,z+d,0,m)
        else: box(x+b,z+a,0,x+d,z+c,0,m)
    r=7 if wide else 4
    rect(-r-2,0,r+2,80,curb);rect(-r,0,r,80,asphalt)
    for i in range(12,70,8):rect(0,i,0,i+3,mark if wide else paint)
    if wide:
        for i in [-4,4]:
            for j in range(13,70,8):rect(i,j,i,j+2,paint)
    for i in range(-r+1,r,2):
        for j in (10,68):rect(i,j,i,j+2,paint)
    for a,b in [(-r-1,21),(r+1,59)]:
        X,Z=(x+a,z+b) if vertical else (x+b,z+a)
        box(X,Z,1,X,Z,4,slate);dot(X,Z,5,lamp)
    if vertical:road[z:z+81,x-r-2:x+r+3]=True
    else:road[z-r-2:z+r+3,x:x+81]=True

nodes=set()
for x in lines:
    for z in lines:
        for v in [True,False]:
            X,Z=(x,z+80) if v else (x+80,z)
            if max(X,Z)>2000 or reserved((X+x)//2,(Z+z)//2):continue
            if not land[z-10:Z+11,x-10:X+11].all():continue
            street(x,z,v,(x if v else z) in (304,544,864,1024,1264,1584,1744))
            nodes.update([(x,z),(X,Z)])
for x,z in nodes:box(x-5,z-5,0,x+5,z+5,0,asphalt)

def bridge(a,b,c,vertical=False,cables=True):
    # pylons, guardrails, suspended deck and matching return ramps
    def fill(t,u,y,T,U,Y,m):
        if vertical:box(c+u,t,y,c+U,T,Y,m)
        else:box(t,c+u,y,T,c+U,Y,m)
    stats["bridges"]+=1
    span=b-a
    lift=min(10,span//14)
    for t in range(a,b+1):
        h=min(lift,(t-a)//4,(b-t)//4)
        fill(t,-9,h-1,t,9,h,asphalt)
        if t%8<4:fill(t,0,h,t,0,h,mark)
        for side in [-1,1]:
            fill(t,side*7,h,t,side*7,h,paint)
            if a+9<t<b-9:fill(t,side*9,h,t,side*9,h+1,steel)
        if h and t%32==0: fill(t,-5,-9,t+1,5,h-1,curb)
        if vertical:road[t,c-10:c+11]=True
        else:road[c-10:c+11,t]=True
    if not cables:return
    for side in [-8,8]:
        for t in range(a+12,b-11):
            k=(t-a)/span
            thick=min(abs(k-.28),abs(k-.72))
            y=lift+4+round(34*max(0,1-thick/.215)**2)
            fill(t,side,y,t,side,y+1,white)
            if t%7==0:fill(t,side,lift+1,t,side,y,iron)
    for t in [a+round(.28*span),a+round(.72*span)]:
        for i in [-8,8]:
            fill(t-2,i-1,-9,t+2,i+1,lift+40,red)
            fill(t-1,i-1,lift+41,t+1,i+1,lift+41,lamp)
        for h in [15,32]:fill(t-1,-8,lift+h,t+1,8,lift+h+2,red)
for z in (864,1264):
    bridge(544,784,z,cables=z==864)
    bridge(1264,1584,z,cables=z==1264)
for x in (864,1024,1264):bridge(1344,1424,x,True,False)
bridge(1424,1664,1264,True,True)
bridge(384,624,1024,True,True)
bridge(1264,1584,1744,False,False)

def park(x,z):
    stats["parks"]+=1
    box(x-28,z-2,0,x+28,z+2,0,stone);box(x-2,z-28,0,x+2,z+28,0,stone)
    box(x-9,z-9,0,x+9,z+9,0,white);box(x-7,z-7,0,x+7,z+7,0,sea)
    box(x-1,z-1,1,x+1,z+1,3,white);dot(x,z,4,lamp)
    for i in [-23,-13,13,23]:
        for j in [-23,-13,13,23]:tree(x+i,z+j)

def building(x,z,w,d,floors,kind):
    stats["buildings"]+=1
    X=x+w-1;Z=z+d-1
    facade=rng.choice([brick,quartz,stone,slate,curb]) if kind!='office' else rng.choice([curb,white,teal,iron,slate])
    pane=rng.choice([aqua,sky,glass])
    h=floors*4+1
    box(x-1,z-1,0,X+1,Z+1,0,curb)
    ring(x,z,1,X,Z,h,facade)
    # Continuous piers, punched windows on all four faces, full floor slabs.
    for j in range(floors):
        y=1+j*4
        if y>1:box(x,z,y,X,Z,y,curb)
        for a in range(x+2,X-2,5):
            for b in (z,Z):box(a,b,y+1,min(X-1,a+2),b,y+2,pane)
        for b in range(z+2,Z-2,5):
            for a in (x,X):box(a,b,y+1,a,min(Z-1,b+2),y+2,pane)
        if kind=='office' and j%4==0:
            ring(x-1,z-1,y,X+1,Z+1,y,white)
        dot(x+w//2,z+d//2,y+3,lamp)
    box(x+w//2-1,Z,1,x+w//2+1,Z,3,air)
    box(x+w//2-2,Z+1,4,x+w//2+2,Z+2,4,white)
    box(x,z,h,X,Z,h,steel);ring(x,z,h+1,X,Z,h+1,facade)
    if kind=='home':
        roof=rng.choice([copper,slate,brick,wood])
        for i in range(d//4+1):
            box(x-1,z-1+i*2,h+i+1,X+1,Z+1-i*2,h+i+1,roof)
        box(X-4,Z-5,h+1,X-3,Z-4,h+3+d//4,brick)
    else:
        box(x+3,z+3,h+1,x+7,z+7,h+3,iron)
        box(X-5,z+4,h+1,X-3,z+6,h+2,dark)
        if floors>=14:
            box(x+5,z+5,h+1,X-5,Z-5,h+5,facade)
            ring(x+4,z+4,h+6,X-4,Z-4,h+6,lamp)
            box(x+w//2,z+d//2,h+6,x+w//2,z+d//2,h+13,iron)
            dot(x+w//2,z+d//2,h+14,red)
        if floors>=6 and rng.random()<.42:
            for y in range(h+2,h+7):
                for i in [-3,3]:
                    dot(x+6+i,Z-6,y,wood);dot(x+6,Z-6+i,y,wood)
            box(x+4,Z-8,h+6,x+8,Z-4,h+10,wood)
            box(x+3,Z-9,h+11,x+9,Z-3,h+11,dark)

def civic(x,z):
    # Use exactly the same validated MCP volume as in the standalone workbench.
    js="""import {compile} from './dist/src/blueprint.js';import fs from 'node:fs';
    console.log(JSON.stringify(compile(JSON.parse(fs.readFileSync('city/civic.json','utf8'))).volume));"""
    vol=json.loads(subprocess.check_output(['node','--input-type=module','-e',js],cwd=ROOT))
    palette={c:material(item['typeId'][10:]) for c,item in vol['key'].items()}
    for y,layer in enumerate(vol['blockLayersBottomToTop']):
        for i,row in enumerate(layer):
            for j,c in enumerate(row):
                if c!='_':dot(x-22+j,z-22+i,y,palette[c])
    stats['buildings']+=1

for x in range(104,1990,80):
    for z in range(104,1990,80):
        if reserved(x,z) or not land[z-30:z+31,x-30:x+31].all():continue
        if road[z-29:z+30,x-29:x+30].any():continue
        if (x,z)==(1064,1064):
            box(x-30,z-30,0,x+30,z+30,0,curb);civic(x,z);continue
        if rng.random()<.11 or (x,z)==(1064,1144):park(x,z);continue
        center=math.hypot(x-1010,(z-908)*.86)
        if center<328:
            box(x-30,z-30,0,x+30,z+30,0,curb)
            floors=min(31,round((1-center/440)*rng.randint(15,32))+4)
            if (x,z)==(984,904): floors=33
            if rng.random()<.55:
                building(x-22,z-21,45,41,floors,'office')
            else:
                for i in [-26,4]:building(x+i,z-22,23,44,max(5,floors+rng.randint(-4,0)),'office')
            for i in [-25,0,25]:tree(x+i,z+26,small=True)
        elif x>1460 and 790<z<1480:
            building(x-27,z-25,55,50,rng.choice([1,2,3]),'factory')
        elif (x<645 and z>1200) or z>1570 or z<745:
            for i in (-26,5):
                for j in (-26,5):
                    building(x+i,z+j,rng.randint(16,21),rng.randint(15,19),rng.choice([1,2,2,3]),'home')
                    tree(x+i+23,z+j+12,small=True)
        else:
            for i in [-27,4]:
                building(x+i,z-24,23,rng.randint(36,48),rng.randint(3,10),'loft')
            tree(x,z+23,small=True)

# International terminal, control tower, runway thresholds, apron and parked airliners.
box(112,166,0,516,769,0,grass)
for x in [160,446]:
    box(x-23,190,0,x+23,745,0,asphalt)
    for i in [-20,20]:
        box(x+i,193,0,x+i,743,0,paint)
        for z in range(202,740,15):dot(x+i,z,0,lamp)
    for z in range(236,710,22):box(x-1,z,0,x+1,z+10,0,paint)
    for i in range(-16,17,4):
        for z in [200,714]:box(x+i,z,0,x+i+1,z+18,0,paint)
    for z in (270,476,650):box(min(303,x),z-7,0,max(303,x),z+7,0,asphalt)
box(210,310,0,398,719,0,curb)
box(259,423,1,347,681,16,sky)
for i in [5,11,16]:box(256,421,i,350,683,i,white)
for i in range(435,675,24):
    for x in (256,350):box(x-1,i,1,x+1,i+1,15,white)
for z in [366,465,544,622]:
    for sign in [-1,1]:
        x=303+sign*69
        box(x-4,z-3,2,x+4,z+3,5,white)
        for dx,dz in [(-3,3),(3,3),(0,-14)]:
            box(x+dx,z+dz,1,x+dx,z+dz+1,3,black)
            dot(x+dx,z+dz,4,iron)
        box(x-3,z-22,5,x+3,z+21,8,white)
        box(x-1,z-25,6,x+1,z+23,7,white)
        box(x-3,z-18,7,x+3,z-16,8,aqua)
        for d in range(20):
            box(x-d,z+d//2,5,x+d,z+3+d//2,5,white)
        box(x-9,z+15,6,x+9,z+18,6,white)
        box(x-1,z+15,8,x+1,z+20,14,red)
box(293,301,1,313,321,44,white)
box(286,294,41,320,328,48,aqua)
for y in [41,49]:box(284,292,y,322,330,y,steel)
box(303,311,50,303,311,63,red);dot(303,311,64,lamp)
box(297,684,0,311,864,0,asphalt)
box(298,672,1,310,684,5,air)
for z in [465,544,622]:
    box(238,z-2,3,268,z+2,7,white)
    box(337,z-2,3,369,z+2,7,white)
    box(238,z-1,4,268,z+1,6,air)
    box(337,z-1,4,369,z+1,6,air)
for x in (241,364):
    for z in range(727,765,6):
        box(x,z,0,x+34,z+4,0,asphalt)
        box(x,z+5,0,x+34,z+5,0,paint)
        for i in [2,11,20,29]:
            box(x+i,z,1,x+i+3,z+2,1,teal if i%2 else red)
            box(x+i+1,z,2,x+i+2,z+2,2,aqua)
stats['buildings']+=2

# East docks: five fingers, container rows, ships and paired quayside gantries.
box(1650,801,0,1809,1439,0,curb)
for z in range(840,1390,115):
    box(1650,z,0,1995,z+54,0,steel)
    box(1660,z+16,0,1960,z+31,0,asphalt)
    for x in range(1670,1920,20):
        for j in [-1,6,37,46]:
            for y in range(1,rng.choice([7,13,19]),6):
                m=rng.choice([teal,red,blue,orange,iron])
                box(x,z+j,y,x+15,z+j+5,y+5,m)
                for i in (0,15):box(x+i,z+j,y,x+i,z+j+5,y+5,slate)
    for x in (1928,1970):
        for dx in (-7,7):
            for dz in (35,49):
                box(x+dx,z+dz,1,x+dx+2,z+dz+2,43,orange)
        box(x-8,z+34,36,x+10,z+52,40,orange)
        box(x-3,z+17,44,x+4,z+83,46,mark)
        box(x-2,z+77,19,x+2,z+78,43,slate)
        box(x-4,z+34,47,x+5,z+46,54,white)
        box(x-4,z+34,51,x+5,z+46,53,aqua)
    # cargo vessel
    box(1840,z+70,-4,1983,z+98,4,red)
    box(1840,z+70,3,1983,z+98,8,slate)
    box(1840,z+71,9,1983,z+97,9,curb)
    for i in range(13):box(1984+i,z+70+i,-3,1984+i,z+98-i,8,slate)
    box(1845,z+73,10,1866,z+95,26,white)
    box(1843,z+71,23,1868,z+97,25,aqua)
    box(1849,z+79,27,1855,z+87,33,red)
    for x in range(1870,1974,18):
        for j in [73,81,89]:box(x,z+j,10,x+15,z+j+5,19,rng.choice([blue,red,white,orange]))

# Seaside stadium with stepped oval stands, turf stripes, floodlights and goals.
cx,cz=1024,1744
for i in range(19):
    for a in range(720):
        r=math.radians(a/2)
        x,z=round(cx+(73+i)*math.cos(r)),round(cz+(46+i)*math.sin(r))
        box(x-1,z-1,1,x+1,z+1,i+1,[blue,blue,paint,teal][i//5])
for x in range(964,1084,10):box(x,1712,0,x+9,1776,0,grass if x%20==4 else moss)
ring(967,1714,0,1081,1774,0,paint);box(cx,1714,0,cx,1774,0,paint)
for i in range(120):dot(cx+round(10*math.cos(i)),cz+round(10*math.sin(i)),0,paint)
for x in (967,1081):
    for z in [1739,1749]:box(x,z,1,x,z,4,paint)
    box(x,1739,4,x,1749,4,paint)
for x in (949,1099):
    for z in [1699,1789]:
        box(x,z,1,x+1,z+1,34,steel)
        box(x-6,z,35,x+6,z+1,41,lamp)
box(1019,1779,1,1029,1815,6,air)
stats['buildings']+=1

# Northern uplands, cliff terraces, forest and observation needle.
Z,X=np.ogrid[:N,:N]
mountains=land & (Z<415)&(X>684)&(X<1630)
hmap=(45*np.exp(-((X-1290)**2+(Z-218)**2)/42500)+27*np.exp(-((X-844)**2+(Z-278)**2)/20100)
      +4*np.sin(X/21)*np.sin(Z/17))
hmap=np.clip(hmap*np.minimum(1,np.maximum(0,415-Z)/55),0,50).astype(int)
hmap[~mountains|shore]=0
for i in range(1,51):
    V[:,:,16+i][hmap>i]=rock
    V[:,:,16+i][hmap==i]=moss
for i in range(8000):
    x,z=rng.randrange(22,N-22),rng.randrange(22,N-22)
    if (x<535 and z<805) or (x>1640 and 760<z<1470) or (918<x<1145 and 1630<z<1850):continue
    if (x-1290)**2+(z-218)**2<45**2 or abs(x-1024)<15 and z<440: continue
    if V[z,x,16+hmap[z,x]] not in (grass,moss):continue
    y=int(hmap[z,x])+1
    if V[z-4:z+5,x-4:x+5,16+y:26+y].any():continue
    if not land[z-4:z+5,x-4:x+5].all() or road[z-4:z+5,x-4:x+5].any():continue
    tree(x,z,y)
for _ in range(4100):
    x,z=rng.randrange(703,1600),rng.randrange(95,401)
    if not mountains[z,x] or (x-1290)**2+(z-218)**2<45**2:continue
    if abs(x-1024)<14 or (x>1010 and abs(z-233)<16):continue
    y=int(hmap[z,x])+1
    if not V[z-3:z+4,x-3:x+4,16+y+3:16+y+12].any():tree(x,z,y)
for z in range(233,385):
    y=int(hmap[z,1024])
    box(1018,z,0,1030,z,y,rock);box(1018,z,y,1030,z,y,asphalt)
    box(1018,z,y+1,1030,z,y+8,air)
for x in range(1024,1280):
    y=int(hmap[233,x])
    box(x,227,0,x,239,y,rock);box(x,227,y,x,239,y,asphalt)
    box(x,227,y+1,x,239,y+10,air)
for y in range(1,146):
    r=24 if y<=50 else 4 if y<=103 else 17 if y<=105 else 15 if y<=115 else 17 if y<=117 else 2 if y<=134 else 1
    m=curb if y<=50 else white if y<=103 else aqua if 106<=y<=115 else red if y>117 and y%8<4 else iron
    for i in range(-r,r+1):
        j=int(math.sqrt(r*r-i*i)); box(1290-j,218+i,y,1290+j,218+i,y,m)
dot(1290,218,146,lamp)
stats['buildings']+=1

# Save deterministic array for the Bedrock writer and preview mesher.
assert V[1091,1064,17:20].sum()==0
assert V[1064,1064,47]==air
assert V[1058,1064,47]==gold
V.tofile(OUT/'blocks.raw')
meta={'palette':list(ids),'stats':stats,'size':[N,V.shape[2],N],'origin':[0,48,0],'spawn':[1064,65,1091],'title':'潮汐湾'}
(OUT/'city.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),'utf8')
print(meta['stats'])
