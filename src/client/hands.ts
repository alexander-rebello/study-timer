export interface HandAngles {
  hour: number;
  minute: number;
  second: number;
}

/** Hand angles in degrees for a remaining time such as "04:05" or "1:02:03". */
export function handAngles(text: string): HandAngles {
  const parts = text.split(':').map((p) => Number.parseInt(p, 10) || 0);
  const [hours, minutes, seconds] = (parts.length === 3 ? parts : [0, ...parts]) as [
    number,
    number,
    number,
  ];
  return {
    hour: ((hours % 12) + minutes / 60) * 30,
    minute: (minutes + seconds / 60) * 6,
    second: seconds * 6,
  };
}
