const SET = { wave: "hair", waiting: "hair", rushing: "hair", sad: "hair", shopping: "suit", beauty: "suit", celebrate: "suit", booked: "suit" };

/** iStylist mascot emoji. expression: wave | shopping | beauty | celebrate | booked | waiting | rushing | sad (named after the artwork) */
export default function Mascot({ expression = "wave", gender = "female", size = 96, className = "" }) {
  return (
    <img
      src={`/mascot/${gender}_${SET[expression] || "hair"}_${expression}.webp`}
      width={size}
      height={size}
      alt=""
      loading="lazy"
      className={className}
    />
  );
}
