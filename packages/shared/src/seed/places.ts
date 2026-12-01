// The places of the invented life: three homes, lived in one after another, and the trips
// taken from them. Cities are real; the life is not.

export interface Spot {
  name: string;
  lat: number;
  lng: number;
}

export interface City {
  name: string;
  tz: string;
  spots: readonly Spot[];
}

/** The homes, in the order they are lived in, with the share of the archive spent in each. */
export const HOMES: readonly (City & { share: number })[] = [
  {
    name: "Portland",
    tz: "America/Los_Angeles",
    share: 0.3,
    spots: [
      { name: "Sellwood, Portland", lat: 45.4715, lng: -122.6529 },
      { name: "Laurelhurst Park, Portland", lat: 45.5211, lng: -122.6257 },
      { name: "Hawthorne, Portland", lat: 45.5121, lng: -122.6307 },
      { name: "Eastbank Esplanade, Portland", lat: 45.5189, lng: -122.6672 },
      { name: "Mount Tabor, Portland", lat: 45.5118, lng: -122.5943 },
      { name: "Alberta, Portland", lat: 45.559, lng: -122.6456 },
    ],
  },
  {
    name: "Edinburgh",
    tz: "Europe/London",
    share: 0.34,
    spots: [
      { name: "Marchmont, Edinburgh", lat: 55.9366, lng: -3.1932 },
      { name: "The Meadows, Edinburgh", lat: 55.9412, lng: -3.1914 },
      { name: "Leith, Edinburgh", lat: 55.9756, lng: -3.1703 },
      { name: "Stockbridge, Edinburgh", lat: 55.9585, lng: -3.2096 },
      { name: "Arthur's Seat, Edinburgh", lat: 55.9441, lng: -3.1618 },
      { name: "Portobello, Edinburgh", lat: 55.9533, lng: -3.1139 },
    ],
  },
  {
    name: "Kyoto",
    tz: "Asia/Tokyo",
    share: 0.36,
    spots: [
      { name: "Demachiyanagi, Kyoto", lat: 35.0304, lng: 135.7729 },
      { name: "Kamo River, Kyoto", lat: 35.0116, lng: 135.7712 },
      { name: "Ichijoji, Kyoto", lat: 35.0439, lng: 135.7883 },
      { name: "Nishijin, Kyoto", lat: 35.0296, lng: 135.7467 },
      { name: "Okazaki, Kyoto", lat: 35.0142, lng: 135.7826 },
      { name: "Arashiyama, Kyoto", lat: 35.0094, lng: 135.6668 },
    ],
  },
];

/** Where trips go. */
export const AWAY: readonly City[] = [
  {
    name: "Lisbon",
    tz: "Europe/Lisbon",
    spots: [{ name: "Alfama, Lisbon", lat: 38.7118, lng: -9.1301 }],
  },
  {
    name: "Reykjavik",
    tz: "Atlantic/Reykjavik",
    spots: [{ name: "Old Harbour, Reykjavik", lat: 64.1512, lng: -21.9443 }],
  },
  {
    name: "Mexico City",
    tz: "America/Mexico_City",
    spots: [{ name: "Coyoacán, Mexico City", lat: 19.3467, lng: -99.1617 }],
  },
  {
    name: "Hanoi",
    tz: "Asia/Ho_Chi_Minh",
    spots: [{ name: "Old Quarter, Hanoi", lat: 21.0341, lng: 105.8507 }],
  },
  {
    name: "Vancouver",
    tz: "America/Vancouver",
    spots: [{ name: "Kitsilano, Vancouver", lat: 49.2684, lng: -123.1683 }],
  },
  {
    name: "Naples",
    tz: "Europe/Rome",
    spots: [{ name: "Spaccanapoli, Naples", lat: 40.8497, lng: 14.2552 }],
  },
  {
    name: "Seoul",
    tz: "Asia/Seoul",
    spots: [{ name: "Ikseon-dong, Seoul", lat: 37.5744, lng: 126.9895 }],
  },
  {
    name: "Marrakesh",
    tz: "Africa/Casablanca",
    spots: [{ name: "Medina, Marrakesh", lat: 31.6258, lng: -7.9891 }],
  },
  {
    name: "New York",
    tz: "America/New_York",
    spots: [{ name: "Fort Greene, New York", lat: 40.6892, lng: -73.9742 }],
  },
  {
    name: "Wellington",
    tz: "Pacific/Auckland",
    spots: [{ name: "Aro Valley, Wellington", lat: -41.2954, lng: 174.7672 }],
  },
  {
    name: "Tromsø",
    tz: "Europe/Oslo",
    spots: [{ name: "Harbour, Tromsø", lat: 69.6496, lng: 18.956 }],
  },
  {
    name: "Taipei",
    tz: "Asia/Taipei",
    spots: [{ name: "Da'an, Taipei", lat: 25.0263, lng: 121.5436 }],
  },
];
