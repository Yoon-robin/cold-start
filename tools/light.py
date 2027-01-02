# 밤 화면의 빛을 진짜 경기 영상과 같은 자로 재요(docs/REALISM.md의 "진짜 경기 영상"). Pillow가 필요해요.
#   python tools/light.py 0,0,1,.7 shots/real/이름/*.jpg      → 까만 몫(12 아래) %, 탄 몫(235 위) %, 25·50·75·90·98번째 밝기, 밝은 데의 빨강/초록, 파랑/초록
#     첫 값은 잴 자리(왼쪽, 위, 폭, 높이 0..1). 보닛 시점에서는 보닛을 뺀 위 0.7을 재요. 마지막 줄은 장면들의 가운데 값이에요
import sys
from PIL import Image
def stat(im,crop):
    w,h=im.size; im=im.crop((int(w*crop[0]),int(h*crop[1]),int(w*(crop[0]+crop[2])),int(h*(crop[1]+crop[3])))).convert('RGB').resize((320,int(320*h*crop[3]/(w*crop[2]))))
    L=[];lo=hi=n=0;R=[0,0,0]
    for r,g,b in im.getdata():
        l=.2126*r+.7152*g+.0722*b;L.append(l);lo+=l<12;hi+=l>235
        if 70<l<225: R[0]+=r;R[1]+=g;R[2]+=b;n+=1
    L.sort();q=lambda p:round(L[int(p*(len(L)-1))])
    return [round(100*lo/len(L)),round(100*hi/len(L)),q(.25),q(.5),q(.75),q(.9),q(.98),round(R[0]/max(1,R[1]),2),round(R[2]/max(1,R[1]),2)]
if __name__=='__main__':
    crop=[float(x) for x in sys.argv[1].split(',')]; rows=[]
    for f in sys.argv[2:]:
        r=stat(Image.open(f),crop); rows.append(r); print(f.split('/')[-1].ljust(14),r)
    print('가운데'.ljust(12),[sorted(r[k] for r in rows)[len(rows)//2] for k in range(9)])
