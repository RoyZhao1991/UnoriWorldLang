// Only format an entire number. Pass decimal strings directly to Intl, so
// exact ledger amounts never get rounded to an intermediate binary double.
export function decimalLiteral(value){
  return (typeof value==='number'&&Number.isFinite(value))||
    (typeof value==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)&&Number.isFinite(Number(value)));
}
const decimalFormatters=new WeakMap();
export function fixedDisplay(str,options){
  if(!decimalLiteral(str))return str;
  let fmt=decimalFormatters.get(options);
  if(!fmt){
    const {decimals,locale='en-US',group=true}=options;
    fmt=new Intl.NumberFormat([locale,'en-US'],{
      minimumFractionDigits:decimals,maximumFractionDigits:decimals,
      roundingMode:'halfExpand',signDisplay:'negative',useGrouping:group
    });
    decimalFormatters.set(options,fmt);
  }
  return (options.prefix??'')+(str[0]==='+'?'+':'')+fmt.format(str)+(options.suffix??'');
}
