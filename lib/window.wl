// A configured import owns one bounded history. No implicit clock or display.
@option
pub type Item=f32
@option(1)
pub const CAPACITY:i32=32
state entries:[Item;CAPACITY]=[Item(0.0);CAPACITY]
state next=0
state used=0

/// Count of accessible entries, capped at CAPACITY.
pub fn size()->i32{return used}
/// Invalidate all samples in constant time.
pub fn clear(){next=0;used=0}
/// Append one value, dropping only the oldest when full.
pub fn push(value:Item){
  entries[next]=value
  next+=1
  if next==CAPACITY{next=0}
  if used<CAPACITY{used+=1}
}
/// Age zero is newest. Invalid ages return zero and never expose old slots.
pub fn recent(age:i32)->Item{
  if age<0 || age>=used{return Item(0.0)}
  let slot=next-1-age
  return entries[if slot<0{slot+CAPACITY}else{slot}]
}
