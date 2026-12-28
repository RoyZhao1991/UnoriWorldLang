#import <Foundation/Foundation.h>
#import <CoreText/CoreText.h>
int main(int argc, char **argv){ @autoreleasepool {
 if(argc!=5)return 2;
 int width=atoi(argv[3]),height=atoi(argv[4]);
 if(width<=0||height<=0||width>16384||height>16384||width*height>8388608)return 2;
 uint8_t *p=calloc(width*height,4);
 if(!p)return 1;
 CGColorSpaceRef cs=CGColorSpaceCreateDeviceRGB();
 CGContextRef ctx=CGBitmapContextCreate(p,width,height,8,width*4,cs,kCGImageAlphaPremultipliedLast|kCGBitmapByteOrder32Big);
 if(!ctx)return 1;
 CGContextSetShouldAntialias(ctx,true);
 CTFontRef font=CTFontCreateWithName((CFStringRef)@(argv[1]),height,NULL);
 NSDictionary *attrs=@{(NSString*)kCTFontAttributeName:(id)font, (NSString*)kCTForegroundColorFromContextAttributeName:@YES};
 NSAttributedString *s=[[NSAttributedString alloc] initWithString:@(argv[2]) attributes:attrs];
 CTLineRef line=CTLineCreateWithAttributedString((CFAttributedStringRef)s);
 CGRect box=CTLineGetBoundsWithOptions(line,kCTLineBoundsUseGlyphPathBounds);
 if(!(box.size.width>0&&box.size.height>0))return 2;
 double scale=.87*fmin(width/box.size.width,height/box.size.height);
 CGContextSetRGBFillColor(ctx,1,1,1,1);
 CGContextTranslateCTM(ctx,.5*width,.5*height);
 CGContextScaleCTM(ctx,scale,scale);
 CGContextSetTextPosition(ctx,-CGRectGetMidX(box),-CGRectGetMidY(box));
 CTLineDraw(line,ctx);
 fprintf(stderr,"%.0f x %.0f\n",box.size.width,box.size.height);
 for(int y=height-1;y>=0;y--)fwrite(p+y*width*4,1,4*width,stdout);
 CFRelease(line);CFRelease(font);CGContextRelease(ctx);CGColorSpaceRelease(cs);free(p);
 return ferror(stdout)?1:0;
}}
