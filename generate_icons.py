import os
from PIL import Image, ImageDraw

def create_icon(size):
    # Create image with transparent background
    img = Image.new("RGBA", (size, size), (14, 17, 29, 255))
    draw = ImageDraw.Draw(img)
    
    # Outer circle border
    margin = size * 0.05
    draw.ellipse(
        [margin, margin, size - margin, size - margin],
        outline=(41, 145, 214, 255),
        width=int(size * 0.03)
    )
    
    # Draw a stylized bus
    # We will draw a rect for the bus body, a rect for the windshield, two circles for wheels
    center_y = size * 0.52
    bus_w = size * 0.45
    bus_h = size * 0.35
    
    bus_left = (size - bus_w) / 2
    bus_top = center_y - (bus_h / 2)
    bus_right = bus_left + bus_w
    bus_bottom = bus_top + bus_h
    
    # Bus body
    draw.rounded_rectangle(
        [bus_left, bus_top, bus_right, bus_bottom],
        radius=int(size * 0.04),
        fill=(41, 145, 214, 255)
    )
    
    # Windshield
    windshield_margin = size * 0.04
    draw.rectangle(
        [bus_left + windshield_margin, bus_top + windshield_margin, bus_right - windshield_margin, bus_top + bus_h * 0.45],
        fill=(14, 17, 29, 255)
    )
    
    # Headlights
    hl_y = bus_bottom - (bus_h * 0.25)
    hl_size = size * 0.04
    draw.ellipse([bus_left + windshield_margin, hl_y, bus_left + windshield_margin + hl_size, hl_y + hl_size], fill=(245, 158, 11, 255)) # Orange headlight
    draw.ellipse([bus_right - windshield_margin - hl_size, hl_y, bus_right - windshield_margin, hl_y + hl_size], fill=(245, 158, 11, 255))
    
    # Location pin badge (top-right of bus)
    pin_r = size * 0.12
    pin_cx = bus_right
    pin_cy = bus_top
    
    # Green pin base
    draw.ellipse([pin_cx - pin_r, pin_cy - pin_r, pin_cx + pin_r, pin_cy + pin_r], fill=(16, 185, 129, 255))
    # Inner dot
    dot_r = pin_r * 0.4
    draw.ellipse([pin_cx - dot_r, pin_cy - dot_r, pin_cx + dot_r, pin_cy + dot_r], fill=(14, 17, 29, 255))
    
    return img

def main():
    os.makedirs("icons", exist_ok=True)
    
    print("Generating PWA icons...")
    icon_192 = create_icon(192)
    icon_192.save("icons/icon-192.png")
    
    icon_512 = create_icon(512)
    icon_512.save("icons/icon-512.png")
    
    print("Icons successfully saved to icons/ directory.")

if __name__ == "__main__":
    main()
