module sensor_if (
  input logic rst_n,
  input logic spi_sclk, spi_cs_n, spi_mosi,
  output logic spi_miso,
  output logic [3:0] data,
  inout wire [1:0] gpio
);
endmodule
