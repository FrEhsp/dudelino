//! SF Symbols for the Mac app: drawn by macOS at run time, handed to the page
//! as PNG masks (src/desk/mac/symbole.ts). Apple's licence allows the symbols
//! only inside apps on its systems, so no symbol lies in this project as a file.

use objc2::rc::autoreleasepool;
use objc2::AllocAnyThread;
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSCompositingOperation, NSDeviceRGBColorSpace, NSFontWeightRegular,
    NSGraphicsContext, NSImage, NSImageSymbolConfiguration,
};
use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

/// The size a symbol is drawn at, in points; the page scales it down.
const PUNKT: f64 = 40.0;
/// Pixels per point: sharp up to 20 px icons on a 3x screen, 40 px ones on a 2x screen.
const FEIN: f64 = 3.0;
/// The square around it: wide symbols (a card, a speaker with its waves) are up to 1.5 times as wide as high.
const RAHMEN: f64 = 1.5;

/// Each symbol as a base64 PNG, its shape in the alpha channel; None where this macOS does not know the name.
/// Runs beside the main thread: NSImage and a bitmap context of its own may be used on any thread.
#[tauri::command(async)]
pub fn mac_symbole(namen: Vec<String>) -> Vec<Option<String>> {
    namen.iter().map(|name| autoreleasepool(|_| png(name)).map(|bytes| base64(&bytes))).collect()
}

fn png(name: &str) -> Option<Vec<u8>> {
    // SAFETY (the extern static): a constant of AppKit, set for the life of the process.
    let weight = unsafe { NSFontWeightRegular };
    let config = NSImageSymbolConfiguration::configurationWithPointSize_weight(PUNKT, weight);
    let image = NSImage::imageWithSystemSymbolName_accessibilityDescription(&NSString::from_str(name), None)?
        .imageWithSymbolConfiguration(&config)?;
    let kante = PUNKT * RAHMEN;
    let pixel = (kante * FEIN) as isize;
    // SAFETY: no planes are passed (null), so AppKit allocates the pixels itself: 8 bits, RGBA, packed.
    let rep = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(), std::ptr::null_mut(), pixel, pixel, 8, 4, true, false, NSDeviceRGBColorSpace, 0, 0,
        )
    }?;
    // The size in points gives the context its scale: AppKit picks and draws the symbol for 3x.
    rep.setSize(NSSize::new(kante, kante));
    let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep)?;
    let size = image.size();
    // Wider than the frame: a little smaller rather than cut off.
    let passt = (kante / size.width.max(size.height)).min(1.0);
    let (w, h) = (size.width * passt, size.height * passt);
    let ziel = NSRect::new(NSPoint::new((kante - w) / 2.0, (kante - h) / 2.0), NSSize::new(w, h));
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&context));
    image.drawInRect_fromRect_operation_fraction(ziel, NSRect::ZERO, NSCompositingOperation::SourceOver, 1.0);
    context.flushGraphics();
    NSGraphicsContext::restoreGraphicsState_class();
    // SAFETY: an empty dictionary has no value of a wrong type.
    let data = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }?;
    Some(data.to_vec())
}

fn base64(bytes: &[u8]) -> String {
    const ZEICHEN: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for teil in bytes.chunks(3) {
        let n = u32::from(teil[0]) << 16 | u32::from(*teil.get(1).unwrap_or(&0)) << 8 | u32::from(*teil.get(2).unwrap_or(&0));
        for i in 0..4 {
            out.push(if i <= teil.len() { ZEICHEN[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_pads_like_everyone_else() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(&[0xfb, 0xff, 0xfe, 0x00]), "+//+AA==");
    }

    #[test]
    fn a_symbol_becomes_a_square_png_and_an_unknown_one_none() {
        let bytes = png("gearshape").expect("gearshape is there since macOS 11");
        assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
        assert_eq!(bytes[16..24], [0, 0, 0, 180, 0, 0, 0, 180]);
        assert!(png("gibt.es.nicht").is_none());
    }

    /// Every symbol the page asks for: read from its table, so a typing error shows here.
    #[test]
    fn macos_knows_every_symbol_of_the_table() {
        let quelle = include_str!("../../web/src/desk/mac/symbole.ts");
        let tabelle = &quelle[quelle.find("const SF").expect("table")..];
        let tabelle = &tabelle[..tabelle.find("};").expect("end of the table")];
        let namen: Vec<&str> = tabelle.lines().skip(1).filter(|l| !l.trim_start().starts_with("//")).flat_map(|zeile| {
            zeile.split(", ").filter_map(|paar| paar.rsplit_once(": '").and_then(|(_, r)| r.split('\'').next()))
        }).collect();
        assert!(namen.len() > 50, "only {} names read", namen.len());
        let fehlt: Vec<&&str> = namen.iter().filter(|n| png(n).is_none()).collect();
        assert!(fehlt.is_empty(), "unknown to this macOS: {fehlt:?}");
    }
}
