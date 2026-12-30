const SET = { hello: "hair", waiting: "hair", late: "hair", sorry: "hair", shopping: "suit", beauty: "suit", celebrate: "suit", booked: "suit" };

/** iStylist mascot emoji. expression: hello | shopping | beauty | celebrate | booked | waiting | late | sorry */
export default function Mascot({ expression = "hello", gender = "female", size = 96, className = "" }) {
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
