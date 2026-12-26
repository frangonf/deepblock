import { calendarWeek, PartialCalendarError } from './calendar';

self.onmessage = async ({ data }: MessageEvent<{ file: File; first: string; last: string }>) => {
  try {
    if (data.file.size > 2 * 1024 * 1024) throw new RangeError();
    self.postMessage(calendarWeek(await data.file.text(), data.first, data.last));
  } catch (error) {
    self.postMessage(error instanceof PartialCalendarError ? 'partial' : null);
  }
};
