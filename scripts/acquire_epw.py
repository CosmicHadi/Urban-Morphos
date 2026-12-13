import urllib.request,re,zipfile,io,json,pathlib
root='https://climate.onebuilding.org/WMO_Region_2_Asia/'
config=[('ARE_United_Arab_Emirates','Dubai.Intl.AP','dubai'),('ARE_United_Arab_Emirates','Abu.Dhabi.Intl.AP','abu-dhabi'),('QAT_Qatar','Doha.Intl.AP','doha'),('SAU_Saudi_Arabia','Riyadh-Khalid.Intl.AP','riyadh')]
items=[]
for country,needle,city in config:
 url=root+country+'/index.html';html=urllib.request.urlopen(url).read().decode();links=re.findall(r'href=["\']([^"\']+)["\']',html,re.I);found=[x for x in links if needle.lower() in x.lower() and '2011-2025.zip' in x]
 if not found and city=='riyadh':
  found=[x for x in links if ('riy' in x.lower() or 'khal' in x.lower()) and '2011-2025.zip' in x]
 if not found: print('No file',city);continue
 from urllib.parse import urljoin
 source=urljoin(url,found[0]);z=zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(source).read()));name=next(n for n in z.namelist() if n.lower().endswith('.epw'));data=z.read(name);pathlib.Path('prototype/dist/weather/'+city+'.epw').write_bytes(data);header=data.decode('utf-8-sig').splitlines()[0].split(',');items.append(dict(city=city,file=city+'.epw',sourceURL=source,station=header[1],period='TMYx 2011–2025',credit='Lawrie & Crawley / Climate.OneBuilding / NOAA ISD + ERA5 solar'));print(city,name,len(data))
pathlib.Path('prototype/dist/weather/catalogue.json').write_text(json.dumps(items,indent=2),encoding='utf-8')

