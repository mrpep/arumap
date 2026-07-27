import requests
import re
import json
from bs4 import BeautifulSoup
import time
import math

ROUTES = [
    {"slug": "l1", "name": "L1 Oranjestad - San Nicolas (via Dakota)"},
    {"slug": "l2", "name": "L2 Oranjestad - San Nicolas (via Dakota, Airport, Caya Jose Geerman & Lago Heights)"},
    {"slug": "l3a", "name": "L3A Oranjestad - San Nicolas (via Cumana, Santa Cruz & Bernhardstraat)"},
    {"slug": "l2-sn", "name": "L2 San Nicolas - Oranjestad (via Congoweg, Airport & Dakota)"},
    {"slug": "l3a-sn", "name": "L3A San Nicolas - Oranjestad (via Lago Heights, Savaneta, St. Cruz & Cumana)"},
    {"slug": "l11", "name": "L11 San Nicolas - Marriott - Oranjestad (NON STOP)"},
    {"slug": "baby-beach", "name": "L900 San Nicolas - Baby Beach"},
    {"slug": "l5", "name": "L5 Oranjestad - Macuarima"},
    {"slug": "l7", "name": "L7 Oranjestad - Marriott (via Noord)"},
    {"slug": "l7a", "name": "L7A Oranjestad - Marriott (via Noord)"},
    {"slug": "l8", "name": "L8 Oranjestad - Sabana Basora"},
    {"slug": "l10a", "name": "L10A Oranjestad - Arashi"},
    {"slug": "l10b", "name": "L10B Oranjestad - Marriott"},
    {"slug": "l10a-arashi", "name": "L10A Arashi - Oranjestad"},
    {"slug": "l10b-marriott", "name": "L10B Marriott - Oranjestad"},
    {"slug": "l10c-arashi", "name": "L10C Arashi - Oranjestad (via HOH)"}
]

def clean_html(text):
    text = text.replace('</br>', '\n').replace('<br>', '\n').replace('<br/>', '\n')
    return re.sub(r'<[^>]*>', '', text).strip()

def haversine_distance(coord1, coord2):
    # coord = [lat, lon]
    R = 6371000 # Earth radius in meters
    lat1, lon1 = math.radians(coord1[0]), math.radians(coord1[1])
    lat2, lon2 = math.radians(coord2[0]), math.radians(coord2[1])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat/2)**2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon/2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
    return R * c

def project_stop_on_path(stop_coord, path_coords):
    # stop_coord = [lat, lon]
    if not path_coords:
        return 0, stop_coord
    
    min_dist = float('inf')
    best_cum_dist = 0
    best_proj_point = path_coords[0]
    
    cum_dist_to_segment_start = 0
    
    for i in range(len(path_coords) - 1):
        A = path_coords[i]
        B = path_coords[i+1]
        
        seg_len = haversine_distance(A, B)
        if seg_len == 0:
            continue
            
        # 2D flat projection in lat/lon coordinates
        ax, ay = A[1], A[0]
        bx, by = B[1], B[0]
        cx, cy = stop_coord[1], stop_coord[0]
        
        vx = bx - ax
        vy = by - ay
        wx = cx - ax
        wy = cy - ay
        
        v_len_sq = vx*vx + vy*vy
        if v_len_sq == 0:
            t = 0
        else:
            t = (wx*vx + wy*vy) / v_len_sq
            t = max(0.0, min(1.0, t))
            
        proj_x = ax + t * vx
        proj_y = ay + t * vy
        proj_point = [proj_y, proj_x]
        
        dist_to_proj = haversine_distance(stop_coord, proj_point)
        
        if dist_to_proj < min_dist:
            min_dist = dist_to_proj
            best_proj_point = proj_point
            best_cum_dist = cum_dist_to_segment_start + t * seg_len
            
        cum_dist_to_segment_start += seg_len
        
    return best_cum_dist, best_proj_point

def parse_schedule_block(list_item_div):
    title_el = list_item_div.find('h4', class_='title')
    desc_el = list_item_div.find('div', class_='desc')
    if not desc_el:
        return None
    
    desc_html = str(desc_el)
    desc_text = clean_html(desc_html)
    
    lines = [l.strip() for l in desc_text.split('\n') if l.strip()]
    
    origin = "Unknown"
    days = "Monday - Sunday"
    
    header_parts = []
    for line in lines:
        if ":" not in line and len(line) > 5:
            header_parts.append(line)
            
    if header_parts:
        origin = header_parts[0]
        if len(header_parts) > 1:
            days = header_parts[1]
            
    times = []
    ul = list_item_div.find('ul', class_='list_custom')
    if ul:
        for li in ul.find_all('li'):
            time_str = clean_html(str(li))
            # Match H:MM or HH:MM
            m = re.search(r'\b(\d{1,2}):(\d{2})\b', time_str)
            if m:
                hour = m.group(1).zfill(2)
                minute = m.group(2)
                times.append(f"{hour}:{minute}")
    else:
        # Fallback regex search
        matches = re.findall(r'\b(\d{1,2}):(\d{2})\b', desc_text)
        for hour, minute in matches:
            times.append(f"{hour.zfill(2)}:{minute}")
            
    return {
        "direction": origin,
        "days": days,
        "times": sorted(list(set(times)))
    }

def scrape_route(route):
    url = f"https://arubus.com/routes-schedules-new/{route['slug']}/"
    print(f"Scraping route {route['slug']} from {url}...")
    headers = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'}
    try:
        r = requests.get(url, headers=headers, timeout=15)
        if r.status_code != 200:
            print(f"Failed to fetch {url}, status code: {r.status_code}")
            return None
    except Exception as e:
        print(f"Exception fetching {url}: {e}")
        return None
        
    soup = BeautifulSoup(r.text, 'html.parser')
    
    # 1. Find uMap iframe or URL
    umap_id = None
    iframes = soup.find_all('iframe')
    for iframe in iframes:
        src = iframe.get('src', '')
        if 'umap.openstreetmap.fr' in src:
            m = re.search(r'/map/[^_?#/]*_?(\d+)', src)
            if m:
                umap_id = m.group(1)
                break
                
    if not umap_id:
        links = soup.find_all('a')
        for link in links:
            href = link.get('href', '')
            if 'umap.openstreetmap.fr' in href:
                m = re.search(r'/map/[^_?#/]*_?(\d+)', href)
                if m:
                    umap_id = m.group(1)
                    break
                    
    # 2. Find schedules
    schedules = []
    list_items = soup.find_all('div', class_='list_item')
    for item in list_items:
        h4 = item.find('h4', class_='title')
        if h4 and ('departure' in h4.text.lower() or 'times' in h4.text.lower() or 'time' in h4.text.lower()):
            sched = parse_schedule_block(item)
            if sched and sched['times']:
                schedules.append(sched)
                
    return {
        "slug": route["slug"],
        "name": route["name"],
        "umap_id": umap_id,
        "schedules": schedules
    }

def download_umap_geojson(umap_id):
    if not umap_id:
        return None
    url = f"https://umap.openstreetmap.fr/map/{umap_id}/download/"
    print(f"Downloading uMap GeoJSON from {url}...")
    headers = {'User-Agent': 'Mozilla/5.0'}
    try:
        r = requests.get(url, headers=headers, timeout=15)
        if r.status_code == 200:
            return r.json()
        else:
            print(f"Failed to download uMap {umap_id}, status: {r.status_code}")
    except Exception as e:
        print(f"Exception downloading uMap {umap_id}: {e}")
    return None

def query_overpass(query):
    endpoints = [
        "https://overpass-api.de/api/interpreter",
        "https://lz4.overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter"
    ]
    headers = {'User-Agent': 'Arumap Scraper'}
    for ep in endpoints:
        print(f"Trying Overpass server: {ep}...")
        try:
            # Try GET request first
            r = requests.get(ep, params={'data': query}, headers=headers, timeout=25)
            if r.status_code == 200:
                return r.json()
            # If that fails, try POST request
            r = requests.post(ep, data=query, headers=headers, timeout=25)
            if r.status_code == 200:
                return r.json()
            print(f"Server {ep} returned status {r.status_code}")
        except Exception as e:
            print(f"Exception querying {ep}: {e}")
    return None

def fetch_osm_pois():
    print("Fetching POIs (landmarks, shops, beaches) from OSM Overpass API...")
    query = """
    [out:json][timeout:30];
    (
      node["natural"="beach"](12.4,-70.07,12.65,-69.85);
      node["tourism"="attraction"](12.4,-70.07,12.65,-69.85);
      node["tourism"="viewpoint"](12.4,-70.07,12.65,-69.85);
      node["shop"="supermarket"](12.4,-70.07,12.65,-69.85);
      node["shop"="mall"](12.4,-70.07,12.65,-69.85);
      node["amenity"="restaurant"](12.4,-70.07,12.65,-69.85);
      node["amenity"="cafe"](12.4,-70.07,12.65,-69.85);
      node["historic"](12.4,-70.07,12.65,-69.85);
    );
    out;
    """
    data = query_overpass(query)
    if not data:
        return []
        
    pois = []
    for element in data.get('elements', []):
        tags = element.get('tags', {})
        name = tags.get('name', tags.get('name:en', 'Unnamed POI'))
        
        category = "other"
        if "natural" in tags and tags["natural"] == "beach":
            category = "beach"
        elif "tourism" in tags and tags["tourism"] in ["attraction", "viewpoint", "museum"]:
            category = "landmark"
        elif "historic" in tags:
            category = "landmark"
        elif "shop" in tags and tags["shop"] in ["supermarket", "mall"]:
            category = "shop"
        elif "amenity" in tags and tags["amenity"] in ["restaurant", "cafe", "fast_food"]:
            category = "restaurant"
            
        lat = element.get('lat')
        lon = element.get('lon')
        
        if lat and lon and name != 'Unnamed POI':
            pois.append({
                "name": name,
                "category": category,
                "lat": lat,
                "lon": lon,
                "tags": {k: v for k, v in tags.items() if k in ['website', 'opening_hours', 'description', 'cuisine', 'brand']}
            })
    print(f"Successfully fetched {len(pois)} POIs from OSM.")
    return pois

def fetch_osm_bus_stops():
    print("Fetching all bus stops in Aruba from OSM Overpass API...")
    query = """
    [out:json][timeout:30];
    (
      node["highway"="bus_stop"](12.4,-70.07,12.65,-69.85);
      node["amenity"="bus_station"](12.4,-70.07,12.65,-69.85);
    );
    out;
    """
    data = query_overpass(query)
    if not data:
        return []
        
    stops = []
    for element in data.get('elements', []):
        tags = element.get('tags', {})
        name = tags.get('name', 'Bus Stop')
        lat = element.get('lat')
        lon = element.get('lon')
        if lat and lon:
            stops.append({
                "name": name,
                "lat": lat,
                "lon": lon
            })
    print(f"Successfully fetched {len(stops)} bus stops from OSM.")
    return stops

def merge_stops(stops_list):
    merged = []
    for s in stops_list:
        duplicate = False
        for m in merged:
            # If coordinates are closer than 50 meters, treat as duplicate
            if haversine_distance([s["lat"], s["lon"]], [m["lat"], m["lon"]]) < 50:
                duplicate = True
                # Keep the more descriptive name if possible
                if len(s["name"]) > len(m["name"]) and s["name"] != 'Bus Stop':
                    m["name"] = s["name"]
                break
        if not duplicate:
            merged.append(s)
    return merged

def main():
    raw_scraped = []
    master_stops = []
    
    # 1. Scrape all routes and collect uMap paths and stops
    for route in ROUTES:
        data = scrape_route(route)
        if data:
            umap_data = download_umap_geojson(data["umap_id"])
            route_paths = []
            if umap_data:
                for layer in umap_data.get("layers", []):
                    for feature in layer.get("features", []):
                        geom = feature.get("geometry", {})
                        props = feature.get("properties", {})
                        name = props.get("name", "Stop")
                        
                        if geom.get("type") == "LineString":
                            coords = [[pt[1], pt[0]] for pt in geom.get("coordinates", [])]
                            route_paths.append({
                                "name": name,
                                "coordinates": coords,
                                "stops": []
                            })
                        elif geom.get("type") == "Point":
                            coords = geom.get("coordinates", [])
                            master_stops.append({
                                "name": name,
                                "lat": coords[1],
                                "lon": coords[0]
                            })
            data["paths"] = route_paths
            raw_scraped.append(data)
        time.sleep(1)
        
    # 2. Fetch OSM bus stops and add to master list
    osm_stops = fetch_osm_bus_stops()
    master_stops.extend(osm_stops)
    
    # 3. Merge duplicate stops
    merged_master_stops = merge_stops(master_stops)
    print(f"Total unique master stops in Aruba: {len(merged_master_stops)}")
    
    # 4. Project master stops onto all path LineStrings
    BUS_SPEED_METERS_PER_MIN = 25000.0 / 60.0
    
    for data in raw_scraped:
        route_stops_for_autocomplete = []
        for path in data.get("paths", []):
            path_coords = path["coordinates"]
            path_stops = []
            
            for stop in merged_master_stops:
                cum_dist, proj_point = project_stop_on_path([stop["lat"], stop["lon"]], path_coords)
                dist_to_path = haversine_distance([stop["lat"], stop["lon"]], proj_point)
                
                # If stop is close to path, associate it (within 500m)
                if dist_to_path < 500:
                    time_offset_min = round(cum_dist / BUS_SPEED_METERS_PER_MIN, 1)
                    path_stops.append({
                        "name": stop["name"],
                        "lat": stop["lat"],
                        "lon": stop["lon"],
                        "distance_from_start": round(cum_dist, 1),
                        "time_offset_minutes": time_offset_min
                    })
                    route_stops_for_autocomplete.append(stop)
            
            # Sort stops sequentially along the path
            path["stops"] = sorted(path_stops, key=lambda x: x["distance_from_start"])
            
        data["stops"] = merge_stops(route_stops_for_autocomplete)
        total_stops = sum(len(p["stops"]) for p in data.get("paths", []))
        print(f"Sequenced {total_stops} stops across paths for route {data['slug']}.")
        
    # Write route data
    with open("routes_data.json", "w") as f:
        json.dump(raw_scraped, f, indent=2)
    print("Saved routes_data.json")
    
    # Fetch and write POI data
    pois = fetch_osm_pois()
    if pois:
        with open("pois.json", "w") as f:
            json.dump(pois, f, indent=2)
        print("Saved pois.json")
    else:
        print("Failed to fetch new POIs; keeping existing pois.json.")

if __name__ == "__main__":
    main()
