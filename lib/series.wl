// Caller supplies the clock by choosing when to record.
@option
pub type Item=f32
@option(1)
pub const CAPACITY:i32=32
@option(1)
pub const EVERY:i32=1
use samples from "std/window" with {Item:Item,CAPACITY:CAPACITY}
state elapsed=0

/// Store the value on every EVERY-th call. Omit the call when paused.
pub fn record(value:Item){
  elapsed+=1
  if elapsed==EVERY{elapsed=0;samples.push(value)}
}
/// Clear the history and restart the sampling interval.
pub fn clear(){elapsed=0;samples.clear()}
pub fn size()->i32{return samples.size()}
pub fn recent(age:i32)->Item{return samples.recent(age)}
