export const maskSecret = (value: string, startVisible = 4, endVisible = 4): string => {
  if (!value) {
    return "";
  }
  if (value.length <= startVisible + endVisible) {
    return "*".repeat(value.length);
  }
  const start = value.slice(0, startVisible);
  const end = value.slice(-endVisible);
  const middle = "*".repeat(Math.max(4, value.length - startVisible - endVisible));
  return `${start}${middle}${end}`;
};

export const truncateText = (value: string, max = 800): string => {
  if (!value) {
    return "";
  }
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max)}...`;
};
