import json
import math
import heapq

def haversine(lat1, lon1, lat2, lon2):
    R = 6371000
    lat1_rad = math.radians(lat1)
    lon1_rad = math.radians(lon1)
    lat2_rad = math.radians(lat2)
    lon2_rad = math.radians(lon2)
    
    dlat = lat2_rad - lat1_rad
    dlon = lon2_rad - lon1_rad
    
    a = math.sin(dlat/2)**2 + math.cos(lat1_rad)*math.cos(lat2_rad)*math.sin(dlon/2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
    return R * c

def test_routing():
    print("Loading routes_data.json...")
    with open("routes_data.json", "r") as f:
        routes = json.load(f)
        
    print(f"Loaded {len(routes)} routes.")
    
    # We will test if we can find a path from Oranjestad to Arashi
    # Start: Oranjestad Bus Station (12.520987, -70.040299)
    # Dest: Arashi Beach (12.601, -70.052)
    start_lat, start_lon = 12.520987, -70.040299
    dest_lat, dest_lon = 12.601, -70.052
    
    print(f"Testing route from Oranjestad ({start_lat}, {start_lon}) to Arashi ({dest_lat}, {dest_lon})...")
    
    # Build graph
    # Find all stops near start
    start_stops = []
    for r in routes:
        for stop in r.get("stops", []):
            dist = haversine(start_lat, start_lon, stop["lat"], stop["lon"])
            if dist < 1200:
                start_stops.append((stop["name"], stop["lat"], stop["lon"], dist))
                
    print(f"Stops within 1.2km of Start: {[s[0] for s in start_stops]}")
    
    # Find stops near destination
    dest_stops = []
    for r in routes:
        for stop in r.get("stops", []):
            dist = haversine(dest_lat, dest_lon, stop["lat"], stop["lon"])
            if dist < 1200:
                dest_stops.append((stop["name"], stop["lat"], stop["lon"], dist))
                
    print(f"Stops within 1.2km of Destination: {[s[0] for s in dest_stops]}")
    
    # Simple Dijkstra state: (time_mins, node_name, current_lat, current_lon, path_taken)
    pq = []
    # Start node at 8:00 AM (480 mins)
    heapq.heappush(pq, (480.0, "Start", start_lat, start_lon, ["Start"]))
    visited = {}
    
    found = False
    
    while pq:
        time_mins, name, lat, lon, path = heapq.heappop(pq)
        
        node_id = f"{name}_{lat:.5f},{lon:.5f}"
        if node_id in visited and visited[node_id] <= time_mins:
            continue
        visited[node_id] = time_mins
        
        # Check if near dest
        dist_to_dest = haversine(lat, lon, dest_lat, dest_lon)
        if dist_to_dest < 1200:
            walk_time = dist_to_dest / 83.3
            print(f"\nSUCCESS! Path found!")
            print(f"Total time: {time_mins + walk_time - 480.0:.1f} minutes")
            print(f"Timeline: {path + [f'Destination (arrive {time_mins + walk_time:.1f} mins)']}")
            found = True
            break
            
        # Walk from Start to nearby stops
        if name == "Start":
            for s_name, s_lat, s_lon, dist in start_stops:
                walk_time = dist / 83.3
                heapq.heappush(pq, (time_mins + walk_time, s_name, s_lat, s_lon, path + [f"Walk to {s_name} ({walk_time:.1f} mins)"]))
                
        # Board bus from current stop
        if name != "Start":
            # Find routes containing this stop
            for r in routes:
                for p in r.get("paths", []):
                    # Check if stop is in path
                    idx = -1
                    for k, st in enumerate(p.get("stops", [])):
                        if st["name"] == name or (abs(st["lat"] - lat) < 0.0001 and abs(st["lon"] - lon) < 0.0001):
                            idx = k
                            break
                            
                    if idx != -1:
                        board_stop = p["stops"][idx]
                        offset_board = board_stop["time_offset_minutes"]
                        
                        # Find next departure
                        for schedule in r.get("schedules", []):
                            for dep_str in schedule.get("times", []):
                                h, m = map(int, dep_str.split(":"))
                                t_dep = h * 60 + m + offset_board
                                
                                # Next bus after arrival time
                                if t_dep >= time_mins + 2.0:
                                    # Ride to subsequent stops
                                    for j in range(idx + 1, len(p["stops"])):
                                        dest_stop = p["stops"][j]
                                        ride_time = dest_stop["time_offset_minutes"] - offset_board
                                        arr_time = h * 60 + m + dest_stop["time_offset_minutes"]
                                        heapq.heappush(pq, (arr_time, dest_stop["name"], dest_stop["lat"], dest_stop["lon"], path + [
                                            f"Wait {t_dep - time_mins:.1f} min at {name}",
                                            f"Ride {r['slug']} from {name} to {dest_stop['name']} ({ride_time:.1f} mins, arrive {arr_time:.1f} mins)"
                                        ]))
                                        
                        # Transfer walk to other stops within 300m
                        for other_r in routes:
                            for other_stop in other_r.get("stops", []):
                                if other_stop["name"] != name:
                                    dist = haversine(lat, lon, other_stop["lat"], other_stop["lon"])
                                    if dist < 300:
                                        walk_time = dist / 83.3
                                        heapq.heappush(pq, (time_mins + walk_time, other_stop["name"], other_stop["lat"], other_stop["lon"], path + [f"Transfer walk to {other_stop['name']} ({walk_time:.1f} mins)"]))
                                        
    if not found:
        print("FAILED: No path found!")

if __name__ == "__main__":
    test_routing()
