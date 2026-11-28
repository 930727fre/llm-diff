// UART transmitter: 8 data bits, no parity, 1 stop bit
// CLKS_PER_BIT = clock frequency / baud rate
module uart_tx #(
    parameter CLKS_PER_BIT = 434   // 50 MHz / 115200
) (
    input  wire       i_clk,
    input  wire       i_rst_n,
    input  wire       i_tx_start,
    input  wire [7:0] i_tx_byte,
    output reg        o_tx_serial,
    output reg        o_tx_active,
    output reg        o_tx_done
);

    localparam S_IDLE  = 3'd0;
    localparam S_START = 3'd1;
    localparam S_DATA  = 3'd2;
    localparam S_STOP  = 3'd3;
    localparam S_CLEAN = 3'd4;

    reg [2:0]  r_state;
    reg [15:0] r_clk_count;
    reg [2:0]  r_bit_index;
    reg [7:0]  r_tx_data;

    always @(posedge i_clk or negedge i_rst_n) begin
        if (!i_rst_n) begin
            r_state     <= S_IDLE;
            r_clk_count <= 16'd0;
            r_bit_index <= 3'd0;
            r_tx_data   <= 8'd0;
            o_tx_serial <= 1'b1;
            o_tx_active <= 1'b0;
            o_tx_done   <= 1'b0;
        end else begin
            case (r_state)
                S_IDLE: begin
                    o_tx_serial <= 1'b1;
                    o_tx_done   <= 1'b0;
                    r_clk_count <= 16'd0;
                    r_bit_index <= 3'd0;
                    if (i_tx_start) begin
                        o_tx_active <= 1'b1;
                        r_tx_data   <= i_tx_byte;
                        r_state     <= S_START;
                    end
                end

                // send start bit (0)
                S_START: begin
                    o_tx_serial <= 1'b0;
                    if (r_clk_count < CLKS_PER_BIT - 1) begin
                        r_clk_count <= r_clk_count + 16'd1;
                    end else begin
                        r_clk_count <= 16'd0;
                        r_state     <= S_DATA;
                    end
                end

                // send 8 data bits, LSB first
                S_DATA: begin
                    o_tx_serial <= r_tx_data[r_bit_index];
                    if (r_clk_count < CLKS_PER_BIT - 1) begin
                        r_clk_count <= r_clk_count + 16'd1;
                    end else begin
                        r_clk_count <= 16'd0;
                        if (r_bit_index < 3'd7) begin
                            r_bit_index <= r_bit_index + 3'd1;
                        end else begin
                            r_bit_index <= 3'd0;
                            r_state     <= S_STOP;
                        end
                    end
                end

                // send stop bit (1)
                S_STOP: begin
                    o_tx_serial <= 1'b1;
                    if (r_clk_count < CLKS_PER_BIT - 1) begin
                        r_clk_count <= r_clk_count + 16'd1;
                    end else begin
                        r_clk_count <= 16'd0;
                        r_state     <= S_CLEAN;
                    end
                end

                // hold done for one cycle
                S_CLEAN: begin
                    o_tx_active <= 1'b0;
                    o_tx_done   <= 1'b1;
                    r_state     <= S_IDLE;
                end

                default: r_state <= S_IDLE;
            endcase
        end
    end

endmodule
